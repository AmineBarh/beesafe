/**
 * FrameAnalysisScreen.js
 *
 * On-device beehive frame analysis using YOLOv11s ONNX model.
 * Model input: 1280×1280, output: (1, 10, 33600) = [4 bbox + 6 classes] × anchors.
 *
 * 6 classes (fixed order):
 *   0 CappedHoneyCell
 *   1 CappedWorkerBroodCell
 *   2 PollenCell
 *   3 UncappedNectarCell
 *   4 UncappedWorkerLarvaCell
 *   5 BeeHiveFrame  ← region of interest, not a cell
 *
 * Drop model at: assets/frame_model.onnx
 * Drop calibration at: assets/calibration.json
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
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { s } from '../src/utils/scaling';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { useHiveStream } from '../context/MqttContext';
import {
  saveAnalysis,
  detectStagnation,
} from '../src/services/frameAnalysisHistory';

// ── Constants ─────────────────────────────────────────────────────────────────

const FRAME_CLASS_NAMES = [
  'CappedHoneyCell',
  'CappedWorkerBroodCell',
  'PollenCell',
  'UncappedNectarCell',
  'UncappedWorkerLarvaCell',
  'BeeHiveFrame',
];

const FRAME_CLASS_LABELS_FR = [
  'Miel operculé',
  'Couvain operculé',
  'Pollen',
  'Nectar non-operculé',
  'Larve ouvrière',
  'Cadre (ROI)',
];

const FRAME_COLORS = [
  '#FFD700', // CappedHoneyCell — amber
  '#FF6B35', // CappedWorkerBroodCell — orange-red
  '#A8D5A2', // PollenCell — sage green
  '#87CEEB', // UncappedNectarCell — sky blue
  '#DDA0DD', // UncappedWorkerLarvaCell — plum
  '#00FF88', // BeeHiveFrame — neon green (not shown as a cell)
];

const MODEL_INPUT_SIZE = 1280;
const IOU_THRESHOLD = 0.45;
// MQTT temperature is considered stale if older than 15 minutes
const MQTT_STALENESS_MS = 15 * 60 * 1000;

// ── Calibration loader ────────────────────────────────────────────────────────

let _calibration = null;
function getCalibration() {
  if (!_calibration) {
    _calibration = require('../assets/calibration.json');
  }
  return _calibration;
}

// ── Post-processor ────────────────────────────────────────────────────────────

/**
 * Decode YOLOv11 ONNX output tensor and apply per-class confidence thresholds.
 *
 * Output shape: (1, 10, N_anchors) = transposed [4 bbox + 6 classes] × anchors.
 * YOLOv11 has NO objectness score — class confidence IS the final score.
 * With simplify=True + opset 12 export, sigmoid is already baked in.
 *
 * Per-class filtering: keep only if score >= calibration.thresholds[className].
 * Falls back to calibration.floor_conf if a class isn't listed.
 */
function postProcessFrame(outputData, calibration) {
  const numClasses = 6;
  const numAnchors = outputData.length / (4 + numClasses);
  const stride = Math.round(numAnchors);
  const detections = [];

  for (let i = 0; i < stride; i++) {
    const cx = outputData[0 * stride + i];
    const cy = outputData[1 * stride + i];
    const w  = outputData[2 * stride + i];
    const h  = outputData[3 * stride + i];

    let bestScore = -1;
    let bestClass = -1;
    for (let c = 0; c < numClasses; c++) {
      const score = outputData[(4 + c) * stride + i];
      if (score > bestScore) { bestScore = score; bestClass = c; }
    }

    if (bestClass === -1) continue;

    const className = FRAME_CLASS_NAMES[bestClass];
    const threshold = calibration.thresholds[className] ?? calibration.floor_conf;

    if (bestScore < threshold) continue;

    // Convert from model coords to normalized 0–1 image coords
    const x1 = Math.max(0, (cx - w / 2) / MODEL_INPUT_SIZE);
    const y1 = Math.max(0, (cy - h / 2) / MODEL_INPUT_SIZE);
    const x2 = Math.min(1, (cx + w / 2) / MODEL_INPUT_SIZE);
    const y2 = Math.min(1, (cy + h / 2) / MODEL_INPUT_SIZE);

    detections.push({ classId: bestClass, score: bestScore, x1, y1, x2, y2 });
  }

  return nms(detections, IOU_THRESHOLD);
}

function iou(a, b) {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const inter = (ix2 - ix1) * (iy2 - iy1);
  const aA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const bA = (b.x2 - b.x1) * (b.y2 - b.y1);
  return inter / (aA + bA - inter);
}

function nms(dets, thresh) {
  dets.sort((a, b) => b.score - a.score);
  const kept = [];
  const sup = new Set();
  for (let i = 0; i < dets.length; i++) {
    if (sup.has(i)) continue;
    kept.push(dets[i]);
    for (let j = i + 1; j < dets.length; j++) {
      if (iou(dets[i], dets[j]) > thresh) sup.add(j);
    }
  }
  return kept;
}

// ── ROI extraction ────────────────────────────────────────────────────────────

/**
 * Extract the highest-confidence BeeHiveFrame box (class 5) as the region of interest.
 * Returns null if no frame box was detected.
 */
function extractROI(detections) {
  const frames = detections.filter(d => d.classId === 5);
  if (frames.length === 0) return null;
  frames.sort((a, b) => b.score - a.score);
  return frames[0];
}

/**
 * Filter cell detections to only those whose center falls inside the ROI.
 */
function filterByROI(detections, roi) {
  if (!roi) return detections.filter(d => d.classId !== 5);
  return detections.filter(d => {
    if (d.classId === 5) return false;
    const cx = (d.x1 + d.x2) / 2;
    const cy = (d.y1 + d.y2) / 2;
    return cx >= roi.x1 && cx <= roi.x2 && cy >= roi.y1 && cy <= roi.y2;
  });
}

// ── Counts & calibration factors ─────────────────────────────────────────────

/**
 * Compute raw counts and calibrated counts per class.
 * calibrated_count = round(raw_count × factors[className])
 */
function computeCounts(cells, calibration) {
  const raw = {};
  const calibrated = {};

  FRAME_CLASS_NAMES.slice(0, 5).forEach(name => { raw[name] = 0; });

  cells.forEach(d => {
    const name = FRAME_CLASS_NAMES[d.classId];
    if (name && d.classId < 5) raw[name] = (raw[name] || 0) + 1;
  });

  Object.keys(raw).forEach(name => {
    const factor = calibration.factors[name] ?? 1.0;
    calibrated[name] = Math.round(raw[name] * factor);
  });

  return { raw, calibrated };
}

/**
 * Compute percentages of visible cells (each class / total cells × 100).
 * Also compute functional groupings.
 */
function computePercentages(calibrated) {
  const total = Object.values(calibrated).reduce((s, v) => s + v, 0);
  if (total === 0) return { total: 0, perClass: {}, brood_total: 0, reserves_total: 0, pollen_total: 0 };

  const perClass = {};
  Object.keys(calibrated).forEach(name => {
    perClass[name] = parseFloat(((calibrated[name] / total) * 100).toFixed(1));
  });

  const brood_total = (perClass['CappedWorkerBroodCell'] || 0) + (perClass['UncappedWorkerLarvaCell'] || 0);
  const reserves_total = (perClass['CappedHoneyCell'] || 0) + (perClass['UncappedNectarCell'] || 0);
  const pollen_total = perClass['PollenCell'] || 0;

  return { total, perClass, brood_total, reserves_total, pollen_total };
}

// ── Spatial brood layout ──────────────────────────────────────────────────────

/**
 * Compute spatial brood layout metrics from cell detection centers,
 * normalized to the ROI bounding box (0–1 within the frame).
 *
 * Returns:
 *   brood_centroid: {x, y}
 *   brood_distance_to_frame_center: number (0–1)
 *   brood_components: number of connected components
 *   largest_brood_component_share: fraction of brood cells in the biggest blob
 *   brood_dispersion: normalized std dev of distances to centroid
 *   layout_flag: 'compact' | 'scattered'
 *   radial_zones: { brood_mean_r, pollen_mean_r, honey_mean_r }
 */
function computeBroodLayout(cells, roi) {
  // Normalize cell centers to ROI space (0–1)
  const roiW = roi ? (roi.x2 - roi.x1) : 1;
  const roiH = roi ? (roi.y2 - roi.y1) : 1;
  const roiX = roi ? roi.x1 : 0;
  const roiY = roi ? roi.y1 : 0;

  const normalize = (det) => ({
    x: ((det.x1 + det.x2) / 2 - roiX) / roiW,
    y: ((det.y1 + det.y2) / 2 - roiY) / roiH,
    classId: det.classId,
  });

  const normed = cells.map(normalize);
  const broodCells = normed.filter(c => c.classId === 1 || c.classId === 4);
  const pollenCells = normed.filter(c => c.classId === 2);
  const honeyCells = normed.filter(c => c.classId === 0 || c.classId === 3);

  if (broodCells.length === 0) {
    return {
      brood_centroid: null,
      brood_distance_to_frame_center: null,
      brood_components: 0,
      largest_brood_component_share: 0,
      brood_dispersion: 1.0,
      layout_flag: 'scattered',
      radial_zones: { brood_mean_r: null, pollen_mean_r: null, honey_mean_r: null },
    };
  }

  // Centroid
  const cx = broodCells.reduce((s, c) => s + c.x, 0) / broodCells.length;
  const cy = broodCells.reduce((s, c) => s + c.y, 0) / broodCells.length;

  // Distance to frame center (0.5, 0.5)
  const distToCenter = Math.sqrt((cx - 0.5) ** 2 + (cy - 0.5) ** 2);

  // Connected components via grid rasterization + BFS
  const GRID = 30; // 30×30 grid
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
        // BFS from this cell
        const queue = [[r, col]];
        visited[r][col] = true;
        let size = 0;
        while (queue.length > 0) {
          const [cr, cc] = queue.shift();
          size++;
          // 8-connected neighbors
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
  const totalGridCells = componentSizes.reduce((s, v) => s + v, 0) || 1;
  const largestShare = numComponents > 0 ? (Math.max(...componentSizes) / totalGridCells) : 0;

  // Dispersion: mean distance of brood cells from centroid
  const distances = broodCells.map(c => Math.sqrt((c.x - cx) ** 2 + (c.y - cy) ** 2));
  const meanDist = distances.reduce((s, d) => s + d, 0) / distances.length;
  const variance = distances.reduce((s, d) => s + (d - meanDist) ** 2, 0) / distances.length;
  const dispersion = Math.sqrt(variance);

  // Layout flag
  const isCompact = numComponents <= 2 && largestShare > 0.6 && dispersion < 0.18 && distToCenter < 0.25;
  const layout_flag = isCompact ? 'compact' : 'scattered';

  // Radial zones (mean radius from brood centroid for each group)
  const meanRadius = (group) => {
    if (group.length === 0) return null;
    return group.reduce((s, c) => s + Math.sqrt((c.x - cx) ** 2 + (c.y - cy) ** 2), 0) / group.length;
  };

  return {
    brood_centroid: { x: parseFloat(cx.toFixed(3)), y: parseFloat(cy.toFixed(3)) },
    brood_distance_to_frame_center: parseFloat(distToCenter.toFixed(3)),
    brood_components: numComponents,
    largest_brood_component_share: parseFloat(largestShare.toFixed(3)),
    brood_dispersion: parseFloat(dispersion.toFixed(3)),
    layout_flag,
    radial_zones: {
      brood_mean_r: meanRadius(broodCells) !== null ? parseFloat(meanRadius(broodCells).toFixed(3)) : null,
      pollen_mean_r: meanRadius(pollenCells) !== null ? parseFloat(meanRadius(pollenCells).toFixed(3)) : null,
      honey_mean_r: meanRadius(honeyCells) !== null ? parseFloat(meanRadius(honeyCells).toFixed(3)) : null,
    },
  };
}

// ── Diagnosis engine ──────────────────────────────────────────────────────────

/**
 * Evaluate colony health from visual analysis + external inputs.
 * Returns { state, signals, diagnosis_ready }
 *
 * External inputs expected: { temperature, colony_weak, eggs_observed, stagnation }
 * temperature: number (°C) or null
 * colony_weak, eggs_observed, stagnation: boolean
 */
function runDiagnosis(percentages, layout, external) {
  const { temperature, colony_weak, eggs_observed, stagnation } = external;

  // Cannot diagnose without key external inputs
  const diagnosis_ready = temperature !== null && colony_weak !== null;
  if (!diagnosis_ready) {
    return { state: 'Diagnostic en attente', signals: ['Fournir la température et l\'évaluation de la force de la colonie.'], diagnosis_ready: false };
  }

  const signals = [];
  const brood_pct = percentages.brood_total;
  const has_larvae = (percentages.perClass?.['UncappedWorkerLarvaCell'] ?? 0) > 1;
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

  // ── Reine insuffisante: low brood + scattered + few larvae + not weak + temp normal ──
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
  // Frame aspect ratio for a Dadant/Langstroth frame ≈ 1.6:1 (width:height)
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

function ClassBar({ name, labelFr, count, pct, color, reliable }) {
  const barPct = Math.min(100, pct);
  return (
    <View style={result.classRow}>
      <View style={[result.classDot, { backgroundColor: color }]} />
      <View style={result.classInfo}>
        <View style={result.classHeader}>
          <Text style={result.classLabel}>{labelFr}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(6) }}>
            {!reliable && (
              <View style={result.unreliableBadge}>
                <Text style={result.unreliableBadgeText}>⚠ faible confiance</Text>
              </View>
            )}
            <Text style={result.classCount}>{count} ({pct.toFixed(1)}%)</Text>
          </View>
        </View>
        <View style={result.barBg}>
          <View style={[result.barFill, { width: `${barPct}%`, backgroundColor: color }]} />
        </View>
      </View>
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

  // ── Model & calibration ─────────────────────────────────────────────────────
  const [modelReady, setModelReady] = useState(false);
  const [modelError, setModelError] = useState(null);
  const sessionRef = useRef(null);
  const calibration = getCalibration();
  const usingPlaceholderCalibration = calibration._note?.includes('PLACEHOLDER');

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

  // ── Load ONNX frame model ───────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { InferenceSession } = await import('onnxruntime-react-native');
        // Drop your 6-class ONNX model at assets/frame_model.onnx
        const modelAsset = require('../assets/frame_model.onnx');
        const session = await InferenceSession.create(modelAsset, {
          intraOpNumThreads: 8,
          executionMode: 'sequential',
        });
        if (!cancelled) { sessionRef.current = session; setModelReady(true); }
      } catch (err) {
        console.error('[FrameAnalysis] Model load error:', err);
        if (!cancelled) setModelError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── JPEG → Float32 tensor ───────────────────────────────────────────────────
  /**
   * Decode a base64 JPEG string into a normalized Float32Array in NCHW layout.
   * Uses a canvas element (works in Expo Web). On native, falls back to a dummy tensor.
   */
  const jpegToTensor = useCallback(async (base64, size) => {
    if (Platform.OS === 'web') {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = size; canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, size, size);
          const { data } = ctx.getImageData(0, 0, size, size);
          const float32 = new Float32Array(3 * size * size);
          const mean = [0.485, 0.456, 0.406];
          const std  = [0.229, 0.224, 0.225];
          for (let i = 0; i < size * size; i++) {
            float32[0 * size * size + i] = (data[i * 4]     / 255 - mean[0]) / std[0];
            float32[1 * size * size + i] = (data[i * 4 + 1] / 255 - mean[1]) / std[1];
            float32[2 * size * size + i] = (data[i * 4 + 2] / 255 - mean[2]) / std[2];
          }
          resolve(float32);
        };
        img.src = `data:image/jpeg;base64,${base64}`;
      });
    }
    // On Android/iOS — best-effort pixel decode from base64 bytes
    const bytes = atob(base64);
    const len = bytes.length;
    const uint8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) uint8[i] = bytes.charCodeAt(i);
    // Simplified: read raw bytes directly as grayscale, replicate to RGB.
    // For accurate results, use a native image decoder (e.g. expo-image).
    const total = 3 * size * size;
    const float32 = new Float32Array(total);
    for (let i = 0; i < size * size; i++) {
      const pixel = (uint8[i % len]) / 255;
      float32[0 * size * size + i] = (pixel - 0.485) / 0.229;
      float32[1 * size * size + i] = (pixel - 0.456) / 0.224;
      float32[2 * size * size + i] = (pixel - 0.406) / 0.225;
    }
    return float32;
  }, []);

  // ── Run full analysis pipeline ──────────────────────────────────────────────
  const runAnalysis = useCallback(async (base64, fromGuide) => {
    if (!sessionRef.current) return;
    setPhase('processing');
    setCapturedWithGuide(fromGuide);

    try {
      const { Tensor } = await import('onnxruntime-react-native');

      let float32Data;
      try {
        float32Data = await jpegToTensor(base64, MODEL_INPUT_SIZE);
      } catch {
        float32Data = new Float32Array(3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE);
      }

      const inputTensor = new Tensor('float32', float32Data, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]);
      const feeds = { [sessionRef.current.inputNames[0]]: inputTensor };
      const results = await sessionRef.current.run(feeds);
      const outputTensor = results[sessionRef.current.outputNames[0]];

      const detections = postProcessFrame(Array.from(outputTensor.data), calibration);
      const roi = extractROI(detections);
      const cells = filterByROI(detections, roi);

      const { raw, calibrated } = computeCounts(cells, calibration);
      const percentages = computePercentages(calibrated);
      const layout = computeBroodLayout(cells, roi);

      // Check for stagnation vs history
      const isStagnant = await detectStagnation(rucheId, percentages.brood_total);

      const result = {
        schema_version: '0.1.0',
        timestamp: new Date().toISOString(),
        rucheId,
        captured_with_guide: fromGuide,
        frame: roi ? {
          center_px: { x: ((roi.x1 + roi.x2) / 2).toFixed(3), y: ((roi.y1 + roi.y2) / 2).toFixed(3) },
          size_px: { w: (roi.x2 - roi.x1).toFixed(3), h: (roi.y2 - roi.y1).toFixed(3) },
        } : null,
        counts: raw,
        counts_calibrated: calibrated,
        percentages_of_visible_cells: percentages,
        brood_layout: layout,
        external: { ...external, stagnation: isStagnant },
        limitations: {
          eggs_measured: false,
          drone_brood_measured: false,
          placeholder_calibration: usingPlaceholderCalibration,
        },
      };

      // Compute initial diagnosis with available external data
      const diag = runDiagnosis(percentages, layout, { ...external, stagnation: isStagnant });
      setAnalysisResult({ ...result, diagnosis: diag });
      setExternal(prev => ({ ...prev, stagnation: isStagnant }));
      setPhase('results');
    } catch (err) {
      console.error('[FrameAnalysis] Pipeline error:', err);
      Alert.alert('Erreur d\'analyse', err.message);
      setPhase('camera');
    }
  }, [calibration, external, rucheId, jpegToTensor, usingPlaceholderCalibration]);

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
    const diag = runDiagnosis(analysisResult.percentages_of_visible_cells, analysisResult.brood_layout, external);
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
        <Text style={styles.processingSubText}>Le modèle IA traite l'image localement</Text>
      </View>
    );
  }

  // ── Results phase ───────────────────────────────────────────────────────────
  if (phase === 'results' && analysisResult) {
    const { counts_calibrated, percentages_of_visible_cells: pct, brood_layout: layout, diagnosis } = analysisResult;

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
          {usingPlaceholderCalibration && (
            <View style={styles.warnBanner}>
              <Feather name="alert-circle" size={s(14)} color="#FF3B30" />
              <Text style={styles.warnText}>Calibration provisoire (placeholder) — remplacez calibration.json avec les valeurs réelles avant utilisation en production.</Text>
            </View>
          )}
          {!analysisResult.frame && (
            <View style={styles.warnBanner}>
              <Feather name="search" size={s(14)} color="#FF9500" />
              <Text style={styles.warnText}>Cadre non détecté — les comptages sont basés sur toute l'image. Réessayez avec une meilleure mise en cadre.</Text>
            </View>
          )}

          {/* Cell counts section */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Comptages des cellules</Text>
            <Text style={styles.sectionSubtitle}>Total visible (calibré) : {Object.values(counts_calibrated).reduce((s, v) => s + v, 0)} cellules</Text>
            {FRAME_CLASS_NAMES.slice(0, 5).map((name, i) => {
              const count = counts_calibrated[name] ?? 0;
              const classPct = pct.perClass?.[name] ?? 0;
              const reliable = calibration.reliable?.[name] ?? true;
              return (
                <ClassBar
                  key={name}
                  name={name}
                  labelFr={FRAME_CLASS_LABELS_FR[i]}
                  count={count}
                  pct={classPct}
                  color={FRAME_COLORS[i]}
                  reliable={reliable}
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
              'Les comptages par cellule sont approximatifs — fiez-vous aux proportions et à la disposition spatiale, pas aux valeurs exactes.',
              'Pollen marqué à faible confiance — à interpréter avec précaution.',
              'Aucune détection d\'œufs, de couvain de mâles, ni de reine (modèle distinct).',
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
            Modèle introuvable — déposez frame_model.onnx dans assets/
          </Text>
        </View>
      )}

      {/* Bottom controls */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + s(16) }]}>
        {!modelReady && !modelError ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10) }}>
            <ActivityIndicator color={Colors.primary} size="small" />
            <Text style={styles.loadingText}>Chargement du modèle IA…</Text>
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

  // Class bars (ResultCard subcomponent)
  classRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(10), gap: s(10) },
  classDot: { width: s(10), height: s(10), borderRadius: s(5), marginTop: s(4) },
  classInfo: { flex: 1 },
  classHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: s(4) },
  classLabel: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurface },
  classCount: { fontSize: s(11), fontFamily: FontFamily.bold, color: Colors.onSurfaceVariant },
  barBg: { height: s(5), backgroundColor: Colors.surfaceContainer, borderRadius: s(Radius.full), overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: s(Radius.full) },
  unreliableBadge: {
    backgroundColor: 'rgba(255,149,0,0.15)', borderRadius: s(4), paddingHorizontal: s(5), paddingVertical: s(2),
  },
  unreliableBadgeText: { fontSize: s(10), fontFamily: FontFamily.bold, color: '#FF9500' },

  // Composition
  compRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: s(4) },
  compLabel: { fontSize: s(12), fontFamily: FontFamily.body, color: Colors.onSurface },
  compValue: { fontSize: s(12), fontFamily: FontFamily.bold, color: Colors.onSurface },
  compBarBg: { height: s(6), backgroundColor: Colors.surfaceContainer, borderRadius: s(Radius.full), overflow: 'hidden' },
  compBarFill: { height: '100%', borderRadius: s(Radius.full) },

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

// ── Sub-component styles for result card ─────────────────────────────────────
const result = styles;
