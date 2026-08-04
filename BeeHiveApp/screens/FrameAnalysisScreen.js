/**
 * FrameAnalysisScreen.js
 *
 * On-device beehive frame analysis using the two-stage cell pipeline:
 *   Stage 1: stage1_heatmap.onnx — tile-based cell-center detector (U-Net)
 *   Stage 2: stage2_classifier.onnx — cell-type classifier (small CNN)
 *
 * 6 cell classes (drop Background):
 *   0 CappedHoney
 *   1 CappedWorkerBrood
 *   2 EmptyComb
 *   3 Pollen
 *   4 UncappedNectar
 *   5 UncappedWorkerLarva
 *
 * Results are ephemeral — no persistence. Leaving the screen discards everything.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Dimensions,
  TextInput,
  Switch,
  Platform,
} from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { s } from '../src/utils/scaling';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { decodeJpegToCHW } from '../src/utils/jpegDecode';
import { useHiveStream } from '../context/MqttContext';
import {
  saveAnalysis,
  detectStagnation,
} from '../src/services/frameAnalysisHistory';
import {
  loadModels,
  modelsReady,
  analyzeFrame,
  CELL_NAMES,
  CELL_LABELS_FR,
  CELL_COLORS,
} from '../src/services/framePipeline';

// ── Constants ─────────────────────────────────────────────────────────────────

// MQTT temperature is considered stale if older than 15 minutes
const MQTT_STALENESS_MS = 15 * 60 * 1000;

// ── Brood layout analysis ─────────────────────────────────────────────────────

/**
 * Compute spatial brood layout metrics from cell centers (full-image pixels).
 * Normalizes to 0–1 using image dimensions.
 *
 * Returns:
 *   brood_centroid: {x, y}
 *   brood_distance_to_frame_center: number (0–1)
 *   brood_components: number of connected components
 *   largest_brood_component_share: fraction of brood cells in the biggest blob
 *   brood_dispersion: normalized std dev of distances to centroid
 *   layout_flag: 'compact' | 'scattered'
 */
function computeBroodLayout(centers, imgW, imgH) {
  // Normalize to 0–1
  const normed = centers.map(c => ({
    x: c.x / imgW,
    y: c.y / imgH,
    cls: c.cls,
  }));

  const broodCells = normed.filter(c => c.cls === 1 || c.cls === 5); // CappedWorkerBrood or UncappedWorkerLarva
  const pollenCells = normed.filter(c => c.cls === 3);
  const honeyCells = normed.filter(c => c.cls === 0 || c.cls === 4); // CappedHoney or UncappedNectar

  if (broodCells.length === 0) {
    return {
      brood_centroid: null,
      brood_distance_to_frame_center: null,
      brood_components: 0,
      largest_brood_component_share: 0,
      brood_dispersion: 1.0,
      layout_flag: 'scattered',
      radial_zones: { brood_mean_r: null, pollen_mean_r: null, honey_mean_r: null },
      spatial: null,
    };
  }

  // Centroid
  const cx = broodCells.reduce((sum, c) => sum + c.x, 0) / broodCells.length;
  const cy = broodCells.reduce((sum, c) => sum + c.y, 0) / broodCells.length;

  // Distance to frame center (0.5, 0.5)
  const distToCenter = Math.sqrt((cx - 0.5) ** 2 + (cy - 0.5) ** 2);

  // Connected components via grid rasterization + BFS
  const GRID = 30;
  const grid = Array.from({ length: GRID }, () => new Array(GRID).fill(false));
  broodCells.forEach(c => {
    const gx = Math.min(GRID - 1, Math.max(0, Math.floor(c.x * GRID)));
    const gy = Math.min(GRID - 1, Math.max(0, Math.floor(c.y * GRID)));
    grid[gy][gx] = true;
  });

  const visited = Array.from({ length: GRID }, () => new Array(GRID).fill(false));
  const componentSizes = [];

  for (let r = 0; r < GRID; r++) {
    for (let col = 0; col < GRID; col++) {
      if (grid[r][col] && !visited[r][col]) {
        const queue = [[r, col]];
        visited[r][col] = true;
        let size = 0;
        while (queue.length > 0) {
          const [cr, cc] = queue.shift();
          size++;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nr = cr + dr;
              const nc = cc + dc;
              if (nr >= 0 && nr < GRID && nc >= 0 && nc < GRID && grid[nr][nc] && !visited[nr][nc]) {
                visited[nr][nc] = true;
                queue.push([nr, nc]);
              }
            }
          }
        }
        componentSizes.push(size);
      }
    }
  }

  const numComponents = componentSizes.length;
  const totalGridCells = componentSizes.reduce((sum, v) => sum + v, 0) || 1;
  const largestShare = numComponents > 0 ? (Math.max(...componentSizes) / totalGridCells) : 0;

  // Dispersion
  const distances = broodCells.map(c => Math.sqrt((c.x - cx) ** 2 + (c.y - cy) ** 2));
  const meanDist = distances.reduce((sum, d) => sum + d, 0) / distances.length;
  const variance = distances.reduce((sum, d) => sum + (d - meanDist) ** 2, 0) / distances.length;
  const dispersion = Math.sqrt(variance);

  // Layout flag
  const isCompact = numComponents <= 2 && largestShare > 0.6 && dispersion < 0.18 && distToCenter < 0.25;
  const layout_flag = isCompact ? 'compact' : 'scattered';

  // Radial zones
  const meanRadius = (group) => {
    if (group.length === 0) return null;
    return group.reduce((sum, c) => sum + Math.sqrt((c.x - cx) ** 2 + (c.y - cy) ** 2), 0) / group.length;
  };
  const bR = meanRadius(broodCells);
  const pR = meanRadius(pollenCells);
  const hR = meanRadius(honeyCells);

  // ── Named spatial metrics: Centrage · Compacité · Zonation · Étendue ────────
  // Each is a 0–1 score (higher = healthier brood-nest organization).
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  // Grid bounding box of occupied brood cells (for solidity / fill ratio)
  let gMinR = GRID, gMaxR = -1, gMinC = GRID, gMaxC = -1;
  for (let r = 0; r < GRID; r++) {
    for (let col = 0; col < GRID; col++) {
      if (grid[r][col]) {
        if (r < gMinR) gMinR = r;
        if (r > gMaxR) gMaxR = r;
        if (col < gMinC) gMinC = col;
        if (col > gMaxC) gMaxC = col;
      }
    }
  }
  const gridBboxArea = (gMaxR >= gMinR && gMaxC >= gMinC)
    ? (gMaxR - gMinR + 1) * (gMaxC - gMinC + 1)
    : 1;
  const occupiedGridCells = totalGridCells; // sum of connected-component sizes

  // Centrage — brood centroid proximity to frame center (0.5, 0.5).
  //   dist 0 → 1.0 ; dist ≥ 0.5 (half a frame off-center) → 0.
  const centrage = clamp01(1 - distToCenter / 0.5);

  // Étendue — how much of the comb the brood spans (grid occupancy).
  //   ~35% of the grid occupied is treated as a full, strong brood nest.
  const extentFraction = occupiedGridCells / (GRID * GRID);
  const etendue = clamp01(extentFraction / 0.35);

  // Compacité — solidity: does the brood fill its own region without holes,
  //   as a single blob? fillRatio (occupied / bounding-box) + largest-blob share.
  const fillRatio = clamp01(occupiedGridCells / gridBboxArea);
  const compacite = clamp01(0.6 * fillRatio + 0.4 * largestShare);

  // Zonation — concentric ordering brood → pollen → honey (radial means).
  //   Fraction of the expected orderings that actually hold.
  const zonChecks = [];
  if (pR != null) zonChecks.push(bR < pR ? 1 : 0);            // brood inside pollen ring
  if (hR != null) zonChecks.push(bR < hR ? 1 : 0);            // brood inside honey arc
  if (pR != null && hR != null) zonChecks.push(pR < hR ? 1 : 0); // pollen between the two
  const zonation = zonChecks.length
    ? zonChecks.reduce((a, b) => a + b, 0) / zonChecks.length
    : null;

  const spatial = {
    centrage: parseFloat(centrage.toFixed(3)),
    compacite: parseFloat(compacite.toFixed(3)),
    zonation: zonation != null ? parseFloat(zonation.toFixed(3)) : null,
    etendue: parseFloat(etendue.toFixed(3)),
    raw: {
      dist_to_center: parseFloat(distToCenter.toFixed(3)),
      fill_ratio: parseFloat(fillRatio.toFixed(3)),
      largest_component_share: parseFloat(largestShare.toFixed(3)),
      extent_fraction: parseFloat(extentFraction.toFixed(3)),
    },
  };

  return {
    brood_centroid: { x: parseFloat(cx.toFixed(3)), y: parseFloat(cy.toFixed(3)) },
    brood_distance_to_frame_center: parseFloat(distToCenter.toFixed(3)),
    brood_components: numComponents,
    largest_brood_component_share: parseFloat(largestShare.toFixed(3)),
    brood_dispersion: parseFloat(dispersion.toFixed(3)),
    layout_flag,
    radial_zones: {
      brood_mean_r: bR !== null ? parseFloat(bR.toFixed(3)) : null,
      pollen_mean_r: pR !== null ? parseFloat(pR.toFixed(3)) : null,
      honey_mean_r: hR !== null ? parseFloat(hR.toFixed(3)) : null,
    },
    spatial,
  };
}

// ── Diagnosis engine ──────────────────────────────────────────────────────────

/**
 * Evaluate colony health from visual analysis + external inputs.
 * Returns { state, signals, diagnosis_ready }
 *
 * External inputs expected: { temperature, colony_weak, eggs_observed, stagnation }
 */
function runDiagnosis(composition, layout, external) {
  const { temperature, colony_weak, eggs_observed, stagnation } = external;

  const diagnosis_ready = temperature !== null && colony_weak !== null;
  if (!diagnosis_ready) {
    return { state: 'Diagnostic en attente', signals: ['Fournir la température et l\'évaluation de la force de la colonie.'], diagnosis_ready: false };
  }

  const signals = [];
  const brood_pct = (composition['CappedWorkerBrood'] || 0) + (composition['UncappedWorkerLarva'] || 0);
  const has_larvae = (composition['UncappedWorkerLarva'] || 0) > 1;
  const temp_low = temperature !== null && temperature < 33;

  // ── Reine à remérer: very low brood + no eggs + stagnation ──────────────
  if (brood_pct < 10 && !eggs_observed && stagnation) {
    if (brood_pct < 10) signals.push(`Couvain très faible (${brood_pct.toFixed(1)}%)`);
    if (!eggs_observed) signals.push('Aucun œuf observé par l\'apiculteur');
    if (stagnation) signals.push('Régression du couvain par rapport à la dernière inspection');
    return { state: 'Reine à remérer', signals, diagnosis_ready: true };
  }

  // ── Couvain refroidi: patchy brood + low temp or weak colony ────────────
  if (layout.layout_flag === 'scattered' && layout.brood_components > 2 && (temp_low || colony_weak)) {
    signals.push(`Couvain fragmenté (${layout.brood_components} zones distinctes)`);
    if (temp_low) signals.push(`Température intérieure basse (${temperature}°C)`);
    if (colony_weak) signals.push('Colonie évaluée comme faible par l\'apiculteur');
    return { state: 'Couvain refroidi', signals, diagnosis_ready: true };
  }

  // ── Reine insuffisante: low brood + scattered + few larvae + not weak ───
  if (brood_pct < 20 && layout.layout_flag === 'scattered' && !has_larvae && !colony_weak && !temp_low) {
    signals.push(`Couvain insuffisant (${brood_pct.toFixed(1)}%)`);
    signals.push('Disposition dispersée — ponte irrégulière');
    signals.push('Peu ou pas de larves ouvrières visibles');
    signals.push('La colonie n\'est pas faible et la température est normale — reine en cause');
    return { state: 'Reine insuffisante', signals, diagnosis_ready: true };
  }

  // ── Nominal ──────────────────────────────────────────────────────────────
  signals.push(`Couvain à ${brood_pct.toFixed(1)}% — disposition ${layout.layout_flag === 'compact' ? 'compacte ✓' : 'acceptable'}`);
  if (eggs_observed) signals.push('Œufs observés — reine active');
  return { state: 'Colonie normale', signals, diagnosis_ready: true };
}

// ── Camera guide overlay ──────────────────────────────────────────────────────

function CameraGuideOverlay({ screenW, screenH }) {
  const RATIO = 1.6;
  const padding = s(32);
  const guideW = screenW - padding * 2;
  const guideH = guideW / RATIO;
  const guideX = padding;
  const guideY = (screenH - guideH) / 2;
  const cornerLen = s(24);
  const borderW = 2;

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      {/* Dim surrounding */}
      <View style={[guide.dimTop, { height: guideY }]} />
      <View style={[guide.dimBottom, { top: guideY + guideH }]} />
      <View style={[guide.dimLeft, { top: guideY, height: guideH, width: guideX }]} />
      <View style={[guide.dimRight, { top: guideY, height: guideH, left: guideX + guideW }]} />

      {/* Corner brackets */}
      {[
        { top: guideY,           left: guideX,           borderTopWidth: borderW,    borderLeftWidth: borderW },
        { top: guideY,           left: guideX + guideW - cornerLen, borderTopWidth: borderW,    borderRightWidth: borderW },
        { top: guideY + guideH - cornerLen, left: guideX,           borderBottomWidth: borderW, borderLeftWidth: borderW },
        { top: guideY + guideH - cornerLen, left: guideX + guideW - cornerLen, borderBottomWidth: borderW, borderRightWidth: borderW },
      ].map((style, idx) => (
        <View
          key={idx}
          style={[guide.corner, { width: cornerLen, height: cornerLen, ...style }]}
        />
      ))}

      {/* Label */}
      <View style={[guide.label, { top: guideY - s(36), left: guideX }]}>
        <Feather name="crop" size={s(13)} color={Colors.primary} />
        <Text style={guide.labelText}>Alignez le cadre dans le rectangle</Text>
      </View>
    </View>
  );
}

const guide = StyleSheet.create({
  dimTop:    { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  dimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  dimLeft:   { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.5)' },
  dimRight:  { position: 'absolute', right: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
  corner: {
    position: 'absolute',
    borderColor: Colors.primary,
  },
  label: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: s(20),
  },
  labelText: {
    color: Colors.primary,
    fontSize: s(12),
    fontFamily: FontFamily.bold,
  },
});

// ── Result card components ────────────────────────────────────────────────────

function ClassBar({ labelFr, pct, color }) {
  const barPct = Math.min(100, pct);
  return (
    <View style={result.classRow}>
      <View style={[result.classDot, { backgroundColor: color }]} />
      <View style={result.classInfo}>
        <View style={result.classHeader}>
          <Text style={result.classLabel}>{labelFr}</Text>
          <Text style={result.classCount}>{pct}%</Text>
        </View>
        <View style={result.barBg}>
          <View style={[result.barFill, { width: `${barPct}%`, backgroundColor: color }]} />
        </View>
      </View>
    </View>
  );
}

// ── Spatial metric scoring (Centrage · Compacité · Zonation · Étendue) ─────────

function spatialStatus(score) {
  if (score == null) return { label: 'N/A', color: Colors.onSurfaceVariant };
  if (score >= 0.66) return { label: 'Bon', color: Colors.primary };
  if (score >= 0.33) return { label: 'Moyen', color: Colors.secondary };
  return { label: 'Mauvais', color: Colors.error };
}

function SpatialScoreBar({ label, hint, score }) {
  const st = spatialStatus(score);
  const pct = score == null ? 0 : Math.round(score * 100);
  return (
    <View style={result.spatialRow}>
      <View style={result.spatialHeader}>
        <Text style={result.spatialLabel}>{label}</Text>
        <Text style={[result.spatialScore, { color: st.color }]}>
          {score == null ? 'N/A' : `${pct}% · ${st.label}`}
        </Text>
      </View>
      <View style={result.barBg}>
        <View style={[result.barFill, { width: `${pct}%`, backgroundColor: st.color }]} />
      </View>
      {hint ? <Text style={result.spatialHint}>{hint}</Text> : null}
    </View>
  );
}

function DiagnosisCard({ diagnosis }) {
  if (!diagnosis.diagnosis_ready) {
    return (
      <View style={result.diagnosisCard}>
        <View style={result.diagnosisHeader}>
          <Feather name="lock" size={s(18)} color="rgba(255,255,255,0.5)" />
          <Text style={[result.diagnosisTitle, { color: 'rgba(255,255,255,0.5)' }]}>
            Diagnostic — données manquantes
          </Text>
        </View>
        {diagnosis.signals.map((s_, i) => (
          <Text key={i} style={result.diagnosisWaiting}>{s_}</Text>
        ))}
      </View>
    );
  }

  const stateColor = {
    'Colonie normale': '#34C759',
    'Reine insuffisante': '#FF9500',
    'Couvain refroidi': '#00B0FF',
    'Reine à remérer': '#FF3B30',
  }[diagnosis.state] || Colors.primary;

  return (
    <View style={[result.diagnosisCard, { borderLeftColor: stateColor }]}>
      <View style={result.diagnosisHeader}>
        <Feather
          name={diagnosis.state === 'Colonie normale' ? 'check-circle' : 'alert-triangle'}
          size={s(18)}
          color={stateColor}
        />
        <Text style={[result.diagnosisTitle, { color: stateColor }]}>{diagnosis.state}</Text>
      </View>
      {diagnosis.signals.map((sig, i) => (
        <View key={i} style={result.signalRow}>
          <View style={[result.signalDot, { backgroundColor: stateColor }]} />
          <Text style={result.signalText}>{sig}</Text>
        </View>
      ))}
    </View>
  );
}

// ── Main Screen ───────────────────────────────────────────────────────────────

export default function FrameAnalysisScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { rucheId, nodeId, rucheName } = route.params || {};
  const { hiveData } = useHiveStream();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);

  // ── UI phase: 'camera' | 'processing' | 'results' ──────────────────────────
  const [phase, setPhase] = useState('camera');
  const [capturedWithGuide, setCapturedWithGuide] = useState(true);

  // ── Model state ─────────────────────────────────────────────────────────────
  const [modelReady, setModelReady] = useState(false);
  const [modelError, setModelError] = useState(null);

  // ── Analysis results ────────────────────────────────────────────────────────
  const [analysisResult, setAnalysisResult] = useState(null);

  // ── External inputs ─────────────────────────────────────────────────────────
  const [external, setExternal] = useState({
    temperature: null,
    colony_weak: false,
    eggs_observed: false,
    stagnation: false,
  });
  const [tempText, setTempText] = useState('');
  const [externalPanelOpen, setExternalPanelOpen] = useState(false);

  const { width: screenW, height: screenH } = Dimensions.get('window');

  // ── Pre-fill temperature from MQTT if fresh ─────────────────────────────────
  useEffect(() => {
    if (!nodeId || !hiveData) return;
    const nodeData = hiveData[nodeId];
    if (!nodeData) return;
    const tempVal = nodeData.temperature?.current;
    const lastUpdated = nodeData.lastUpdated;
    const isStale = !lastUpdated || (Date.now() - lastUpdated > MQTT_STALENESS_MS);
    if (typeof tempVal === 'number' && !isStale) {
      setTempText(String(tempVal));
      setExternal(prev => ({ ...prev, temperature: tempVal }));
    }
  }, [nodeId, hiveData]);

  // ── Load ONNX models (two-stage pipeline) ───────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient || Constants.appOwnership === 'expo';
        if (isExpoGo) {
          throw new Error('Les modules natifs (ONNX Runtime, ExpoMaps) nécessitent un Development Build. Utilisez "npx expo run:ios" ou le Dev Client (Expo Go ne contient pas ONNX Runtime).');
        }
        if (Platform.OS === 'web') {
          throw new Error('Analyse IA disponible uniquement sur l\'application mobile (Android/iOS)');
        }
        const ort = await import('onnxruntime-react-native');
        await loadModels(ort);
        if (!cancelled) setModelReady(true);
      } catch (err) {
        console.error('[FrameAnalysis] Model load error:', err);
        if (!cancelled) setModelError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── JPEG → Float32 tensor (RGB / 255, CHW) ─────────────────────────────────
  /**
   * Decode a base64 JPEG string into a normalized Float32Array in CHW layout.
   * Returns { pixels, width, height }.
   */
  const jpegToPixels = useCallback(async (base64) => {
    if (Platform.OS === 'web') {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const W = img.width;
          const H = img.height;
          const canvas = document.createElement('canvas');
          canvas.width = W; canvas.height = H;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, W, H);
          const { data } = ctx.getImageData(0, 0, W, H);
          const float32 = new Float32Array(3 * W * H);
          for (let i = 0; i < W * H; i++) {
            float32[0 * W * H + i] = data[i * 4]     / 255.0;
            float32[1 * W * H + i] = data[i * 4 + 1] / 255.0;
            float32[2 * W * H + i] = data[i * 4 + 2] / 255.0;
          }
          resolve({ pixels: float32, width: W, height: H });
        };
        img.src = `data:image/jpeg;base64,${base64}`;
      });
    }
    // On Android/iOS — properly decode the JPEG into RGB pixels (jpeg-js).
    // (Previously read raw JPEG bytes as grayscale with a fabricated size →
    //  the whole analysis ran on noise.) Downscale long side to 1600px:
    //  cells stay ~30px (in model range) but tile count drops ~4× → big speedup.
    return decodeJpegToCHW(base64, { maxSide: 1600 });
  }, []);

  // ── Run full analysis pipeline ──────────────────────────────────────────────
  const runAnalysis = useCallback(async (base64, fromGuide) => {
    if (!modelsReady()) return;
    setPhase('processing');
    setCapturedWithGuide(fromGuide);

    try {
      const { pixels, width, height } = await jpegToPixels(base64);
      const { composition, centers, totalApprox } = await analyzeFrame(pixels, width, height);

      // Compute brood layout from centers
      const layout = computeBroodLayout(centers, width, height);

      // Brood percentage for stagnation detection
      const brood_pct = (composition['CappedWorkerBrood'] || 0) + (composition['UncappedWorkerLarva'] || 0);
      const isStagnant = await detectStagnation(rucheId, brood_pct);

      // Functional groupings
      const reserves_pct = (composition['CappedHoney'] || 0) + (composition['UncappedNectar'] || 0);
      const pollen_pct = composition['Pollen'] || 0;

      const result = {
        schema_version: '0.3.0',
        timestamp: new Date().toISOString(),
        rucheId,
        captured_with_guide: fromGuide,
        composition,
        total_approx: totalApprox,
        percentages_of_visible_cells: {
          total: totalApprox,
          perClass: composition,
          brood_total: brood_pct,
          reserves_total: reserves_pct,
          pollen_total: pollen_pct,
        },
        brood_layout: layout,
        external: { ...external, stagnation: isStagnant },
        limitations: {
          eggs_measured: false,
          drone_brood_measured: false,
        },
      };

      // Compute initial diagnosis
      const diag = runDiagnosis(composition, layout, { ...external, stagnation: isStagnant });
      setAnalysisResult({ ...result, diagnosis: diag });
      setExternal(prev => ({ ...prev, stagnation: isStagnant }));
      setPhase('results');
    } catch (err) {
      console.error('[FrameAnalysis] Pipeline error:', err);
      Alert.alert('Erreur d\'analyse', err.message);
      setPhase('camera');
    }
  }, [external, rucheId, jpegToPixels]);

  // ── Capture from camera ─────────────────────────────────────────────────────
  const captureFromCamera = useCallback(async () => {
    if (!cameraRef.current) return;
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.85, base64: true, skipProcessing: true });
      await runAnalysis(pic.base64, true);
    } catch (err) {
      Alert.alert('Erreur de capture', err.message);
    }
  }, [runAnalysis]);

  // ── Load from gallery ───────────────────────────────────────────────────────
  const loadFromGallery = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        quality: 0.9,
        base64: true,
        allowsEditing: false,
      });
      if (!result.canceled && result.assets?.[0]?.base64) {
        await runAnalysis(result.assets[0].base64, false);
      }
    } catch (err) {
      Alert.alert('Erreur galerie', err.message);
    }
  }, [runAnalysis]);

  // ── Re-run diagnosis when external inputs change ────────────────────────────
  useEffect(() => {
    if (!analysisResult) return;
    const diag = runDiagnosis(analysisResult.composition, analysisResult.brood_layout, external);
    setAnalysisResult(prev => ({ ...prev, diagnosis: diag, external }));
  }, [external]);

  // ── Save to history ─────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    if (!analysisResult) return;
    await saveAnalysis(rucheId, analysisResult);
    Alert.alert('Sauvegardé', 'L\'analyse a été enregistrée dans l\'historique de la ruche.');
  }, [analysisResult, rucheId]);

  // ── Permission gates ────────────────────────────────────────────────────────
  if (!permission) {
    return <View style={styles.center}><ActivityIndicator color={Colors.primary} size="large" /></View>;
  }

  if (!permission.granted && phase === 'camera') {
    return (
      <View style={[styles.center, { paddingHorizontal: s(32) }]}>
        <Feather name="camera-off" size={48} color={Colors.onSurfaceVariant} style={{ marginBottom: s(16) }} />
        <Text style={styles.permText}>L'accès à la caméra est requis pour analyser le cadre.</Text>
        <TouchableOpacity style={styles.permBtn} onPress={requestPermission} activeOpacity={0.8}>
          <Text style={styles.permBtnText}>Autoriser la caméra</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Processing phase ────────────────────────────────────────────────────────
  if (phase === 'processing') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.primary} size="large" />
        <Text style={styles.processingText}>Analyse du cadre en cours…</Text>
        <Text style={styles.processingSubText}>Détection des cellules par IA (2 étapes)</Text>
      </View>
    );
  }

  // ── Results phase ───────────────────────────────────────────────────────────
  if (phase === 'results' && analysisResult) {
    const { composition, total_approx, percentages_of_visible_cells: pct, brood_layout: layout, diagnosis } = analysisResult;

    return (
      <View style={[styles.root, { backgroundColor: Colors.background }]}>
        {/* Top bar */}
        <View style={[styles.resultsTopBar, { paddingTop: insets.top + s(8) }]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => setPhase('camera')} activeOpacity={0.8}>
            <Feather name="arrow-left" size={20} color={Colors.onSurface} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.resultsTitle}>Résultats — Analyse de Cadre</Text>
            {rucheName && <Text style={styles.resultsSubtitle}>{rucheName}</Text>}
          </View>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.85}>
            <Feather name="save" size={s(16)} color={Colors.onPrimary} />
            <Text style={styles.saveBtnText}>Sauvegarder</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: s(16), paddingBottom: insets.bottom + s(32) }}
          showsVerticalScrollIndicator={false}
        >
          {/* Warnings */}
          {!capturedWithGuide && (
            <View style={styles.warnBanner}>
              <Feather name="alert-triangle" size={s(14)} color="#FF9500" />
              <Text style={styles.warnText}>Photo depuis la galerie — l'angle n'a pas été vérifié, la précision peut être réduite.</Text>
            </View>
          )}

          {/* Cell counts section */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Composition des cellules</Text>
            <Text style={styles.sectionSubtitle}>~{total_approx} cellules détectées</Text>
            {CELL_NAMES.map((name, i) => {
              const classPct = composition[name] ?? 0;
              if (classPct === 0) return null;
              return (
                <ClassBar
                  key={name}
                  labelFr={CELL_LABELS_FR[i]}
                  pct={classPct}
                  color={CELL_COLORS[i]}
                />
              );
            })}
          </View>

          {/* Composition summary */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Composition fonctionnelle</Text>
            {[
              { label: 'Couvain total', value: pct.brood_total, color: '#FF6B35' },
              { label: 'Réserves (miel + nectar)', value: pct.reserves_total, color: '#FFD700' },
              { label: 'Pollen', value: pct.pollen_total, color: '#A8D5A2' },
            ].map(({ label, value, color }) => (
              <View key={label} style={{ marginBottom: s(10) }}>
                <View style={styles.compRow}>
                  <Text style={styles.compLabel}>{label}</Text>
                  <Text style={styles.compValue}>{value.toFixed(1)}%</Text>
                </View>
                <View style={styles.compBarBg}>
                  <View style={[styles.compBarFill, { width: `${Math.min(100, value)}%`, backgroundColor: color }]} />
                </View>
              </View>
            ))}
          </View>

          {/* Named spatial metrics: Centrage · Compacité · Zonation · Étendue */}
          {layout.spatial && (
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Analyse spatiale du couvain</Text>
              <Text style={styles.sectionSubtitle}>Qualité de la disposition de la ponte sur le cadre</Text>
              <SpatialScoreBar
                label="Centrage"
                hint="Le couvain est-il regroupé au centre du cadre ?"
                score={layout.spatial.centrage}
              />
              <SpatialScoreBar
                label="Compacité"
                hint="La ponte est-elle solide et sans trous (couvain en mosaïque = signal reine) ?"
                score={layout.spatial.compacite}
              />
              <SpatialScoreBar
                label="Zonation"
                hint="Couvain au centre, puis pollen, puis miel en couronnes concentriques ?"
                score={layout.spatial.zonation}
              />
              <SpatialScoreBar
                label="Étendue"
                hint="Quelle part du cadre le couvain occupe-t-il (force de la colonie) ?"
                score={layout.spatial.etendue}
              />
            </View>
          )}

          {/* Brood layout */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Disposition spatiale du couvain</Text>
            <View style={styles.layoutRow}>
              <View style={[styles.layoutBadge, { backgroundColor: layout.layout_flag === 'compact' ? 'rgba(52,199,89,0.15)' : 'rgba(255,59,48,0.15)' }]}>
                <Feather
                  name={layout.layout_flag === 'compact' ? 'check-circle' : 'alert-circle'}
                  size={s(16)}
                  color={layout.layout_flag === 'compact' ? '#34C759' : '#FF3B30'}
                />
                <Text style={[styles.layoutBadgeText, { color: layout.layout_flag === 'compact' ? '#34C759' : '#FF3B30' }]}>
                  {layout.layout_flag === 'compact' ? 'Compact' : 'Dispersé'}
                </Text>
              </View>
            </View>
            {[
              { label: 'Zones de couvain distinctes', value: layout.brood_components ?? '–' },
              { label: 'Part du plus grand groupe', value: layout.largest_brood_component_share != null ? `${(layout.largest_brood_component_share * 100).toFixed(0)}%` : '–' },
              { label: 'Score de dispersion', value: layout.brood_dispersion?.toFixed(3) ?? '–' },
              { label: 'Distance au centre du cadre', value: layout.brood_distance_to_frame_center?.toFixed(3) ?? '–' },
            ].map(({ label, value }) => (
              <View key={label} style={styles.metricRow}>
                <Text style={styles.metricLabel}>{label}</Text>
                <Text style={styles.metricValue}>{String(value)}</Text>
              </View>
            ))}
            {layout.radial_zones?.brood_mean_r != null && (
              <View style={styles.zonationRow}>
                <Text style={styles.sectionSubtitle}>Zonation radiale (r moyen depuis le centroïde)</Text>
                {[
                  { label: 'Couvain', r: layout.radial_zones.brood_mean_r, color: '#FF6B35' },
                  { label: 'Pollen', r: layout.radial_zones.pollen_mean_r, color: '#A8D5A2' },
                  { label: 'Miel/Nectar', r: layout.radial_zones.honey_mean_r, color: '#FFD700' },
                ].map(({ label, r, color }) => r != null && (
                  <View key={label} style={styles.metricRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(6) }}>
                      <View style={{ width: s(8), height: s(8), borderRadius: 4, backgroundColor: color }} />
                      <Text style={styles.metricLabel}>{label}</Text>
                    </View>
                    <Text style={styles.metricValue}>r = {r.toFixed(3)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* External inputs */}
          <TouchableOpacity
            style={styles.sectionCard}
            onPress={() => setExternalPanelOpen(p => !p)}
            activeOpacity={0.85}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sectionTitle}>Données apiculteur</Text>
              <Feather name={externalPanelOpen ? 'chevron-up' : 'chevron-down'} size={s(18)} color={Colors.onSurfaceVariant} />
            </View>
            {!externalPanelOpen && (
              <Text style={styles.sectionSubtitle}>
                {external.temperature != null ? `Température: ${external.temperature}°C` : 'Température non renseignée'} · Taper pour compléter
              </Text>
            )}
          </TouchableOpacity>

          {externalPanelOpen && (
            <View style={[styles.sectionCard, { marginTop: -s(8) }]}>
              <View style={styles.inputRow}>
                <Text style={styles.inputLabel}>Température intérieure (°C)</Text>
                <TextInput
                  style={styles.textInput}
                  value={tempText}
                  onChangeText={v => {
                    setTempText(v);
                    const n = parseFloat(v);
                    setExternal(prev => ({ ...prev, temperature: isNaN(n) ? null : n }));
                  }}
                  keyboardType="numeric"
                  placeholder="ex: 34.5"
                  placeholderTextColor="rgba(0,0,0,0.3)"
                />
              </View>
              {[
                { key: 'colony_weak', label: 'Colonie évaluée comme faible' },
                { key: 'eggs_observed', label: 'Œufs observés (ponte récente)' },
              ].map(({ key, label }) => (
                <View key={key} style={styles.switchRow}>
                  <Text style={styles.inputLabel}>{label}</Text>
                  <Switch
                    value={external[key]}
                    onValueChange={v => setExternal(prev => ({ ...prev, [key]: v }))}
                    trackColor={{ false: '#ddd', true: Colors.primary }}
                    thumbColor="#fff"
                  />
                </View>
              ))}
              <View style={styles.switchRow}>
                <View>
                  <Text style={styles.inputLabel}>Stagnation détectée</Text>
                  <Text style={styles.inputHint}>Auto-calculé depuis l'historique</Text>
                </View>
                <Switch
                  value={external.stagnation}
                  onValueChange={v => setExternal(prev => ({ ...prev, stagnation: v }))}
                  trackColor={{ false: '#ddd', true: Colors.error }}
                  thumbColor="#fff"
                />
              </View>
            </View>
          )}

          {/* Diagnosis */}
          {analysisResult.diagnosis && (
            <DiagnosisCard diagnosis={analysisResult.diagnosis} />
          )}

          {/* Limitations */}
          <View style={styles.limitationsCard}>
            <Text style={styles.limitationsTitle}>Limites de l'analyse</Text>
            {[
              'Les comptages sont approximatifs (~) — fiez-vous aux proportions, pas aux valeurs exactes.',
              'Pipeline à deux étapes : détection de centres + classification par patch.',
              'Aucune détection d\'œufs, de couvain de mâles, ni de reine.',
              'Une couverture dense d\'abeilles ou une photo inclinée dégrade les résultats.',
            ].map((txt, i) => (
              <View key={i} style={styles.limitRow}>
                <Text style={styles.limitBullet}>•</Text>
                <Text style={styles.limitText}>{txt}</Text>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    );
  }

  // ── Camera phase ────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        mode="picture"
      />

      {/* Frame alignment guide */}
      <CameraGuideOverlay screenW={screenW} screenH={screenH} />

      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + s(8) }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.8}
        >
          <Feather name="x" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Analyse de Cadre</Text>
          {rucheName && <Text style={styles.subtitle}>{rucheName}</Text>}
        </View>
      </View>

      {/* Model error */}
      {modelError && (
        <View style={styles.modelErrorBanner}>
          <Feather name="alert-triangle" size={s(14)} color="#FF3B30" />
          <Text style={styles.modelErrorText}>
            {typeof modelError === 'string' ? modelError : 'Erreur de chargement des modèles'}
          </Text>
        </View>
      )}

      {/* Bottom controls */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + s(16) }]}>
        {!modelReady && !modelError ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10) }}>
            <ActivityIndicator color={Colors.primary} size="small" />
            <Text style={styles.loadingText}>Chargement des modèles IA…</Text>
          </View>
        ) : (
          <>
            <TouchableOpacity
              style={styles.galleryBtn}
              onPress={loadFromGallery}
              activeOpacity={0.85}
              disabled={!modelReady}
            >
              <Feather name="image" size={s(18)} color="#fff" />
              <Text style={styles.galleryBtnText}>Depuis la galerie</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.captureBtn, (!modelReady || !!modelError) && { opacity: 0.5 }]}
              onPress={captureFromCamera}
              activeOpacity={0.85}
              disabled={!modelReady || !!modelError}
            >
              <Feather name="aperture" size={s(22)} color={Colors.onPrimary} />
              <Text style={styles.captureBtnText}>Analyser le cadre</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' },

  // Camera phase
  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: s(Spacing.lg), paddingBottom: s(Spacing.md),
    backgroundColor: 'rgba(0,0,0,0.65)',
    gap: s(12),
  },
  title: { fontSize: s(14), fontFamily: FontFamily.bold, color: '#fff' },
  subtitle: { fontSize: s(11), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.6)', marginTop: s(2) },
  backBtn: {
    width: s(40), height: s(40), borderRadius: s(20),
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  bottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: s(16), paddingHorizontal: s(Spacing.xl), paddingTop: s(Spacing.md),
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  captureBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: s(Spacing.sm), backgroundColor: Colors.primary,
    paddingVertical: s(14), borderRadius: s(Radius.full),
  },
  captureBtnText: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.onPrimary },
  galleryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: s(6),
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: s(16), paddingVertical: s(14),
    borderRadius: s(Radius.full),
  },
  galleryBtnText: { fontSize: s(13), fontFamily: FontFamily.bold, color: '#fff' },
  loadingText: { color: '#fff', fontFamily: FontFamily.body, fontSize: s(13) },
  modelErrorBanner: {
    position: 'absolute', bottom: s(120), left: s(16), right: s(16),
    backgroundColor: 'rgba(255,59,48,0.15)', borderWidth: 1, borderColor: '#FF3B30',
    borderRadius: s(Radius.md), flexDirection: 'row', alignItems: 'center', gap: s(8),
    paddingHorizontal: s(12), paddingVertical: s(10),
  },
  modelErrorText: { color: '#FF3B30', fontFamily: FontFamily.body, fontSize: s(12), flex: 1 },

  // Permission / loading
  permText: { fontSize: s(16), fontFamily: FontFamily.body, color: Colors.onSurface, textAlign: 'center', marginBottom: s(20) },
  permBtn: { backgroundColor: Colors.primary, paddingHorizontal: s(32), paddingVertical: s(14), borderRadius: s(Radius.full) },
  permBtnText: { fontSize: s(15), fontFamily: FontFamily.bold, color: Colors.onPrimary },
  processingText: { marginTop: s(20), fontSize: s(16), fontFamily: FontFamily.bold, color: Colors.onSurface },
  processingSubText: { marginTop: s(6), fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },

  // Results phase
  resultsTopBar: {
    flexDirection: 'row', alignItems: 'center', gap: s(12),
    paddingHorizontal: s(Spacing.lg), paddingBottom: s(Spacing.md),
    backgroundColor: Colors.surface,
    borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainer,
  },
  resultsTitle: { fontSize: s(14), fontFamily: FontFamily.bold, color: Colors.onSurface },
  resultsSubtitle: { fontSize: s(11), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', gap: s(6),
    backgroundColor: Colors.primary, paddingHorizontal: s(12), paddingVertical: s(8),
    borderRadius: s(Radius.full),
  },
  saveBtnText: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onPrimary },

  // Warnings
  warnBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: s(8),
    backgroundColor: 'rgba(255,149,0,0.1)', borderWidth: 1, borderColor: 'rgba(255,149,0,0.3)',
    borderRadius: s(Radius.sm), padding: s(12), marginTop: s(12),
  },
  warnText: { flex: 1, fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },

  // Cards
  sectionCard: {
    backgroundColor: Colors.surface, borderRadius: s(Radius.md),
    padding: s(16), marginTop: s(12),
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: { fontSize: s(14), fontFamily: FontFamily.bold, color: Colors.onSurface, marginBottom: s(4) },
  sectionSubtitle: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginBottom: s(12) },

  // Class bars
  classRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(10), gap: s(10) },
  classDot: { width: s(10), height: s(10), borderRadius: s(5), marginTop: s(4) },
  classInfo: { flex: 1 },
  classHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: s(4) },
  classLabel: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurface },
  classCount: { fontSize: s(11), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant },
  barBg: { height: s(5), backgroundColor: Colors.surfaceContainer, borderRadius: s(Radius.full), overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: s(Radius.full) },

  // Composition
  compRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: s(4) },
  compLabel: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurface },
  compValue: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onSurface },
  compBarBg: { height: s(6), backgroundColor: Colors.surfaceContainer, borderRadius: s(Radius.full), overflow: 'hidden' },
  compBarFill: { height: '100%', borderRadius: s(Radius.full) },

  // Spatial metric bars
  spatialRow: { marginTop: s(12) },
  spatialHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: s(5) },
  spatialLabel: { fontSize: s(13), fontFamily: FontFamily.bold, color: Colors.onSurface },
  spatialScore: { fontSize: s(12), fontFamily: FontFamily.bold },
  spatialHint: { fontSize: s(11), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant, marginTop: s(4) },

  // Layout section
  layoutRow: { marginBottom: s(12) },
  layoutBadge: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start',
    gap: s(6), paddingHorizontal: s(12), paddingVertical: s(6), borderRadius: s(Radius.full),
  },
  layoutBadgeText: { fontSize: s(13), fontFamily: FontFamily.bold },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: s(5), borderBottomWidth: 1, borderBottomColor: Colors.surfaceContainer },
  metricLabel: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
  metricValue: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onSurface },
  zonationRow: { marginTop: s(12) },

  // External inputs
  inputRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: s(14) },
  inputLabel: { fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurface, flex: 1 },
  inputHint: { fontSize: s(11), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
  textInput: {
    width: s(90), borderWidth: 1, borderColor: Colors.surfaceContainer,
    borderRadius: s(Radius.sm), paddingHorizontal: s(10), paddingVertical: s(6),
    fontSize: s(13), fontFamily: FontFamily.body, color: Colors.onSurface,
    textAlign: 'right',
  },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: s(14) },

  // Diagnosis
  diagnosisCard: {
    backgroundColor: Colors.surface, borderRadius: s(Radius.md),
    padding: s(16), marginTop: s(12), borderLeftWidth: 4, borderLeftColor: Colors.primary,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  diagnosisHeader: { flexDirection: 'row', alignItems: 'center', gap: s(8), marginBottom: s(10) },
  diagnosisTitle: { fontSize: s(15), fontFamily: FontFamily.bold },
  diagnosisWaiting: { fontSize: s(12), fontFamily: FontFamily.body, color: 'rgba(255,255,255,0.5)' },
  signalRow: { flexDirection: 'row', alignItems: 'flex-start', gap: s(8), marginBottom: s(6) },
  signalDot: { width: s(6), height: s(6), borderRadius: s(3), marginTop: s(5) },
  signalText: { flex: 1, fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurface },

  // Limitations
  limitationsCard: {
    backgroundColor: Colors.surfaceContainerLow, borderRadius: s(Radius.md),
    padding: s(14), marginTop: s(12),
  },
  limitationsTitle: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant, marginBottom: s(8) },
  limitRow: { flexDirection: 'row', gap: s(6), marginBottom: s(4) },
  limitBullet: { fontSize: s(12), color: Colors.onSurfaceVariant },
  limitText: { flex: 1, fontSize: s(11), fontFamily: FontFamily.body, color: Colors.onSurfaceVariant },
});

// ── Sub-component styles alias ───────────────────────────────────────────────
const result = styles;
