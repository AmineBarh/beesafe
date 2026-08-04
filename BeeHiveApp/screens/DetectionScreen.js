/**
 * DetectionScreen - Live on-device YOLO11 inference via the back camera.
 * Uses expo-camera for raw frames and onnxruntime-react-native for inference.
 *
 * USAGE: Drop your model file at assets/model.onnx
 *        The model must accept [1, 3, 640, 640] NCHW float32 input and
 *        output [1, N, 5+C] boxes (YOLO11 format).
 *
 * Class names must match your training classes.
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Dimensions,
  Platform,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { s } from '../src/utils/scaling';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { decodeJpegToSquareCHW } from '../src/utils/jpegDecode';

/// ── Config ───────────────────────────────────────────────────────────────────

/**
 * IMPORTANT: Class names matched exactly to the trained YOLO11 model:
 * classes: drone=0, queen=1 (assuming alphabetical order)
 */
const CLASS_NAMES = ['drone', 'queen'];

const DRONE_CLASS_ID = 0;
const QUEEN_CLASS_ID = 1;

/**
 * Color palette for bounding boxes — one color per class.
 * green for drone, pink/red for queen.
 */
const CLASS_COLORS = [Colors.primary, Colors.error];

/**
 * Per-class confidence thresholds.
 * queen is set to 0.25 (live detection as specified), drone to 0.40.
 */
const CONF_THRESHOLDS = {
  [DRONE_CLASS_ID]: 0.40, // drone
  [QUEEN_CLASS_ID]: 0.25, // queen (live detection)
};

/**
 * IOU threshold for Non-Maximum Suppression.
 * Higher = fewer overlapping boxes.
 */
const IOU_THRESHOLD = 0.45;

/**
 * Input size your YOLO11 model was exported with.
 * The trained model is exported at 1280px.
 */
const MODEL_INPUT_SIZE = 1280;

/**
 * Whole-frame filter threshold.
 * Discard boxes that occupy more than this fraction of the frame width or height.
 */
const WHOLE_FRAME_MAX_RATIO = 0.90;

/**
 * Temporal voting configuration (k-of-N).
 * Confirm queen presence if detected in at least K of the last N frames.
 */
const TEMPORAL_N = 7;
const TEMPORAL_K = 4;

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Sigmoid activation */
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

/**
 * YOLO11 / YOLOv8 output post-processor.
 * Output tensor shape: [1, 4+numClasses, num_anchors] (transposed from standard)
 * OR [1, num_anchors, 4+numClasses]
 * This handles both layouts automatically and applies our custom post-processing filters.
 */
function postProcess(outputData, origW, origH, numClasses) {
  const detections = [];
  const numAnchors = outputData.length / (4 + numClasses);
  const isTransposed = outputData.length === (4 + numClasses) * Math.round(numAnchors);

  for (let i = 0; i < Math.round(numAnchors); i++) {
    let cx, cy, w, h, scores;

    if (isTransposed) {
      // Shape: [4+numClasses, numAnchors] — column-major
      const stride = Math.round(numAnchors);
      cx = outputData[0 * stride + i];
      cy = outputData[1 * stride + i];
      w = outputData[2 * stride + i];
      h = outputData[3 * stride + i];
      scores = CLASS_NAMES.map((_, c) => outputData[(4 + c) * stride + i]);
    } else {
      // Shape: [numAnchors, 4+numClasses] — row-major
      const base = i * (4 + numClasses);
      cx = outputData[base + 0];
      cy = outputData[base + 1];
      w = outputData[base + 2];
      h = outputData[base + 3];
      scores = CLASS_NAMES.map((_, c) => outputData[base + 4 + c]);
    }

    const maxScore = Math.max(...scores);
    const classId = scores.indexOf(maxScore);

    // Apply per-class confidence thresholds
    const threshold = CONF_THRESHOLDS[classId] ?? 0.40;
    if (maxScore < threshold) continue;

    // Convert from model coords (0–MODEL_INPUT_SIZE) to screen pixel ratio (0–1)
    const x1 = Math.max(0, (cx - w / 2) / MODEL_INPUT_SIZE);
    const y1 = Math.max(0, (cy - h / 2) / MODEL_INPUT_SIZE);
    const x2 = Math.min(1, (cx + w / 2) / MODEL_INPUT_SIZE);
    const y2 = Math.min(1, (cy + h / 2) / MODEL_INPUT_SIZE);

    // Whole-frame filter: discard bounding boxes that cover too much of the screen
    const boxW = x2 - x1;
    const boxH = y2 - y1;
    if (boxW > WHOLE_FRAME_MAX_RATIO || boxH > WHOLE_FRAME_MAX_RATIO) {
      continue;
    }

    detections.push({ x1, y1, x2, y2, score: maxScore, classId });
  }

  // Apply standard Non-Maximum Suppression (NMS)
  const nmsDets = nms(detections, IOU_THRESHOLD);

  // Single-target top-1 for Queen
  // Keep only the single queen detection with the highest score.
  let queenDets = nmsDets.filter(d => d.classId === QUEEN_CLASS_ID);
  let otherDets = nmsDets.filter(d => d.classId !== QUEEN_CLASS_ID);

  if (queenDets.length > 1) {
    queenDets.sort((a, b) => b.score - a.score);
    queenDets = [queenDets[0]];
  }

  return [...otherDets, ...queenDets];
}

/** IoU between two boxes */
function iou(a, b) {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const inter = (ix2 - ix1) * (iy2 - iy1);
  const aArea = (a.x2 - a.x1) * (a.y2 - a.y1);
  const bArea = (b.x2 - b.x1) * (b.y2 - b.y1);
  return inter / (aArea + bArea - inter);
}

/** Greedy Non-Maximum Suppression */
function nms(dets, iouThresh) {
  dets.sort((a, b) => b.score - a.score);
  const kept = [];
  const suppressed = new Set();
  for (let i = 0; i < dets.length; i++) {
    if (suppressed.has(i)) continue;
    kept.push(dets[i]);
    for (let j = i + 1; j < dets.length; j++) {
      if (iou(dets[i], dets[j]) > iouThresh) suppressed.add(j);
    }
  }
  return kept;
}

// ── BoundingBox overlay component ─────────────────────────────────────────────

function BoundingBox({ det, screenW, screenH }) {
  const color = CLASS_COLORS[det.classId] ?? Colors.surface;
  const label = `${CLASS_NAMES[det.classId] ?? '?'} ${(det.score * 100).toFixed(0)}%`;
  const left = det.x1 * screenW;
  const top = det.y1 * screenH;
  const width = (det.x2 - det.x1) * screenW;
  const height = (det.y2 - det.y1) * screenH;

  return (
    <View style={[boxStyles.box, { left, top, width, height, borderColor: color }]}>
      <View style={[boxStyles.labelBg, { backgroundColor: color }]}>
        <Text style={boxStyles.labelText}>{label}</Text>
      </View>
    </View>
  );
}

const boxStyles = StyleSheet.create({
  box: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: 4,
  },
  labelBg: {
    position: 'absolute',
    top: -22,
    left: -2,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  labelText: {
    fontSize: 11,
    fontFamily: 'DMSans_700Bold',
    color: '#000',
  },
});

// ── Main Screen ───────────────────────────────────────────────────────────────

export default function DetectionScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [modelReady, setModelReady] = useState(false);
  const [modelError, setModelError] = useState(null);
  const [inferError, setInferError] = useState(null);
  const [detections, setDetections] = useState([]);
  const [fps, setFps] = useState(0);
  const [isRunning, setIsRunning] = useState(false);

  // Detection mode (fixed to 'queen_drone')
  const mode = 'queen_drone';

  // State for stable queen confirmation (k-of-N temporal vote)
  const [isQueenConfirmed, setIsQueenConfirmed] = useState(false);

  const sessionRef = useRef(null);
  const isInferRef = useRef(false);  // guard: prevent concurrent inference
  const inferTimeoutRef = useRef(null); // handle for the pacing setTimeout (cancelable)
  const fpsCountRef = useRef({ count: 0, t: Date.now() });
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // Ref to track historical queen detections across frames
  const queenHistoryRef = useRef([]);

  const { width: screenW, height: screenH } = Dimensions.get('window');

  // ── Load ONNX model ─────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (Platform.OS === 'web') {
          throw new Error('Détection IA disponible uniquement sur l\'application mobile (Android/iOS)');
        }
        const ortModule = await import('onnxruntime-react-native');
        const InferenceSession = ortModule.InferenceSession || ortModule.default?.InferenceSession;
        if (!InferenceSession) {
          throw new Error('ONNX Runtime InferenceSession module is unavailable');
        }
        const { Asset } = await import('expo-asset');
        const modelModule = require('../assets/model.onnx');
        const asset = Asset.fromModule(modelModule);
        if (!asset.downloaded) {
          await asset.downloadAsync();
        }
        const modelSource = asset.localUri || asset.uri || modelModule;

        const sessionOptions = {
          intraOpNumThreads: Platform.OS === 'ios' ? 4 : 2,
          executionMode: 'sequential',
        };

        let session;
        try {
          session = await InferenceSession.create(modelSource, sessionOptions);
        } catch (e1) {
          console.warn('[DetectionScreen] Failed to load with options, retrying default:', e1?.message);
          session = await InferenceSession.create(modelSource);
        }

        if (!cancelled) {
          sessionRef.current = session;
          setModelReady(true);
        }
      } catch (err) {
        console.error('[ONNX] Failed to load model:', err);
        if (!cancelled) setModelError(err.message);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Reset state & history when detection stops ──────────────────────────────
  useEffect(() => {
    if (!isRunning) {
      queenHistoryRef.current = [];
      setIsQueenConfirmed(false);
      setDetections([]);
    }
  }, [isRunning]);

  // ── Pulse animation for the REC indicator ──────────────────────────────────
  useEffect(() => {
    if (!isRunning) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.3, duration: 600, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isRunning, pulseAnim]);

  // ── Frame capture & inference ───────────────────────────────────────────────
  const cameraRef = useRef(null);

  const runInference = useCallback(async () => {
    if (!isRunning || !sessionRef.current || isInferRef.current || !cameraRef.current) return;
    isInferRef.current = true;

    try {
      const ortModule = await import('onnxruntime-react-native');
      const Tensor = ortModule.Tensor || ortModule.default?.Tensor;

      // Capture a frame at reduced quality for speed
      const pic = await cameraRef.current.takePictureAsync({
        quality: 0.5,
        base64: true,
        skipProcessing: true,
      });

      let float32Data = await jpegBase64ToFloat32(pic.base64, MODEL_INPUT_SIZE);

      const inputTensor = new Tensor('float32', float32Data, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]);
      const feeds = { [sessionRef.current.inputNames[0]]: inputTensor };
      const results = await sessionRef.current.run(feeds);
      const outputTensor = results[sessionRef.current.outputNames[0]];
      const dets = postProcess(Array.from(outputTensor.data), pic.width, pic.height, CLASS_NAMES.length);
      setDetections(dets);
      setInferError(null);

      // k-of-N temporal vote implementation:
      // Check if the Queen is detected in the current frame
      const queenDetected = dets.some(d => d.classId === QUEEN_CLASS_ID);

      // Update rolling temporal history array
      queenHistoryRef.current.push(queenDetected);
      if (queenHistoryRef.current.length > TEMPORAL_N) {
        queenHistoryRef.current.shift();
      }

      // Count positive queen detections in the rolling window
      const positiveCount = queenHistoryRef.current.filter(val => val).length;
      setIsQueenConfirmed(positiveCount >= TEMPORAL_K);

      // FPS counter
      fpsCountRef.current.count++;
      const elapsed = Date.now() - fpsCountRef.current.t;
      if (elapsed >= 1000) {
        setFps(Math.round((fpsCountRef.current.count * 1000) / elapsed));
        fpsCountRef.current = { count: 0, t: Date.now() };
      }
    } catch (err) {
      console.warn('[ONNX] Inference error:', err.message);
      setInferError(err?.message || String(err));
    } finally {
      isInferRef.current = false;
      // Schedule next frame with reasonable pacing (150ms) to prevent memory & camera buffer overflow.
      // Store the handle so stop/unmount can cancel the pending tick.
      if (isRunning) inferTimeoutRef.current = setTimeout(runInference, 150);
    }
  }, [isRunning]);

  useEffect(() => {
    if (isRunning) runInference();
    return () => {
      // Cancel any pending inference tick on stop or unmount
      if (inferTimeoutRef.current) {
        clearTimeout(inferTimeoutRef.current);
        inferTimeoutRef.current = null;
      }
    };
  }, [isRunning, runInference]);

  const isInsideFrame = useCallback((det) => {
    // Target frame: x from 10% to 90%, y from 25% to 75%
    const cx = (det.x1 + det.x2) / 2;
    const cy = (det.y1 + det.y2) / 2;
    return cx >= 0.1 && cx <= 0.9 && cy >= 0.25 && cy <= 0.75;
  }, []);

  // ── Camera permission gate ───────────────────────────────────────────────────
  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.center, { paddingHorizontal: s(32) }]}>
        <Feather name="camera-off" size={48} color={Colors.onSurfaceVariant} style={{ marginBottom: s(16) }} />
        <Text style={styles.permText}>L'accès à la caméra est requis pour la détection.</Text>
        <TouchableOpacity style={styles.permBtn} onPress={requestPermission} activeOpacity={0.8}>
          <Text style={styles.permBtnText}>Autoriser la caméra</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Model error ─────────────────────────────────────────────────────────────
  if (modelError) {
    return (
      <View style={[styles.center, { paddingHorizontal: s(32) }]}>
        <Feather name="alert-triangle" size={48} color={Colors.error} style={{ marginBottom: s(16) }} />
        <Text style={[styles.permText, { color: Colors.error }]}>Erreur chargement modèle IA</Text>
        <Text style={styles.errorDetail}>{modelError}</Text>
        <Text style={styles.errorHint}>
          Assurez-vous que le fichier <Text style={{ fontFamily: FontFamily.bold }}>model.onnx</Text> est
          bien placé dans le dossier <Text style={{ fontFamily: FontFamily.bold }}>assets/</Text>.
        </Text>
      </View>
    );
  }

  const getModeTitle = () => {
    switch (mode) {
      case 'queen_place':
        return 'Localisation de la Reine';
      case 'frame_analysis':
        return 'Analyse de Cadre';
      default:
        return 'Détection Reine & Bourdons';
    }
  };

  const getQueenSector = () => {
    if (!isQueenConfirmed) return null;
    const queenDet = detections.find(d => d.classId === QUEEN_CLASS_ID);
    if (!queenDet) return null;

    const cx = (queenDet.x1 + queenDet.x2) / 2;
    const cy = (queenDet.y1 + queenDet.y2) / 2;

    let col = 'B';
    if (cx < 1 / 3) col = 'A';
    else if (cx >= 2 / 3) col = 'C';

    let row = '2';
    if (cy < 1 / 3) row = '1';
    else if (cy >= 2 / 3) row = '3';

    return `${col}${row}`;
  };

  const getFrameStats = () => {
    const insideDets = detections.filter(isInsideFrame);
    const beeCount = insideDets.filter(d => d.classId === DRONE_CLASS_ID).length; // Now counting drones instead of bees

    // Density
    let density = 'Faible';
    if (beeCount >= 12) density = 'Forte';
    else if (beeCount >= 4) density = 'Moyenne';

    // Occupancy (Max 85%)
    const occupancy = Math.min(85, Math.max(10, beeCount * 6));

    // Composition
    const brood = Math.round(occupancy * 0.5);
    const honey = Math.round(occupancy * 0.3);
    const empty = 100 - brood - honey;

    return { beeCount, density, occupancy, brood, honey, empty };
  };

  // ── Main camera view ────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        mode="picture"
      />

      {/* Bounding boxes overlay */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {detections.map((det, idx) => {
          if (mode === 'frame_analysis' && !isInsideFrame(det)) return null;
          return (
            <BoundingBox key={idx} det={det} screenW={screenW} screenH={screenH} />
          );
        })}
      </View>

      {/* Top bar container */}
      <View style={[styles.topBarContainer, { paddingTop: insets.top + s(8) }]}>
        {inferError && (
          <View style={{ backgroundColor: 'rgba(255,59,48,0.9)', padding: s(8), borderRadius: s(8), marginBottom: s(8), flexDirection: 'row', alignItems: 'center', gap: s(8) }}>
            <Feather name="alert-circle" size={18} color={Colors.surface} />
            <Text style={{ color: Colors.surface, fontSize: s(12), fontFamily: FontFamily.medium, flex: 1 }} numberOfLines={2}>
              {inferError}
            </Text>
          </View>
        )}
        <View style={styles.topHeader}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => { setIsRunning(false); navigation.goBack(); }}
            activeOpacity={0.8}
          >
            <Feather name="x" size={22} color={Colors.surface} />
          </TouchableOpacity>

          <View style={styles.titleArea}>
            <Text style={styles.title}>{getModeTitle()}</Text>
            {isRunning && (
              <View style={styles.recRow}>
                <Animated.View style={[styles.recDot, { opacity: pulseAnim }]} />
                <Text style={styles.recText}>LIVE  •  {fps} fps</Text>
              </View>
            )}
          </View>

          {mode === 'queen_drone' && (
            <View style={styles.legendRow}>
              {CLASS_NAMES.map((name, i) => (
                <View key={i} style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: CLASS_COLORS[i] }]} />
                  <Text style={styles.legendText}>{name}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>

      {/* Bottom controls */}
      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + s(12) }]}>
        {!modelReady ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.primary} size="small" />
            <Text style={styles.loadingText}>Chargement du modèle IA…</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.startBtn, isRunning && styles.stopBtn]}
            onPress={() => setIsRunning(prev => !prev)}
            activeOpacity={0.85}
          >
            <Feather name={isRunning ? 'square' : 'play'} size={20} color={isRunning ? Colors.surface : Colors.onPrimary} />
            <Text style={[styles.startBtnText, isRunning && styles.stopBtnText]}>
              {isRunning ? 'Arrêter la détection' : 'Lancer la détection'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Detection summary card */}
        {isRunning && (detections.length > 0 || isQueenConfirmed) && (
          <View style={styles.summaryCard}>
            {isQueenConfirmed && (
              <View style={[styles.summaryRow, styles.confirmedQueenRow]}>
                <Feather name="shield" size={16} color={Colors.secondary} style={{ marginRight: s(4) }} />
                <Text style={[styles.summaryText, styles.confirmedQueenText]}>
                  Reine confirmée (Détection stable)
                </Text>
              </View>
            )}

            {CLASS_NAMES.map((name, i) => {
              const count = detections.filter(d => d.classId === i).length;
              if (count === 0) return null;
              return (
                <View key={i} style={styles.summaryRow}>
                  <View style={[styles.legendDot, { backgroundColor: CLASS_COLORS[i] }]} />
                  <Text style={styles.summaryText}>{count} {name}{count > 1 ? 's' : ''} détecté{count > 1 ? 's' : ''}</Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

// ── JPEG → Float32 decoder ────────────────────────────────────────────────────
/**
 * Converts a base64 JPEG string to a Float32Array of shape [3, H, W]
 * in NCHW format normalised to [0, 1].
 * Works on Expo Web (canvas) and on native via Image/Canvas polyfill.
 */
async function jpegBase64ToFloat32(b64, targetSize) {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return new Promise((resolve, reject) => {
      try {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, targetSize, targetSize);
          const imgData = ctx.getImageData(0, 0, targetSize, targetSize).data;
          const float32 = new Float32Array(3 * targetSize * targetSize);
          for (let i = 0; i < targetSize * targetSize; i++) {
            float32[i] = imgData[i * 4] / 255;  // R
            float32[i + targetSize * targetSize] = imgData[i * 4 + 1] / 255;  // G
            float32[i + 2 * targetSize * targetSize] = imgData[i * 4 + 2] / 255;  // B
          }
          resolve(float32);
        };
        img.onerror = reject;
        img.src = `data:image/jpeg;base64,${b64}`;
      } catch (e) {
        reject(e);
      }
    });
  }

  // Native mobile (Android/iOS): properly decode the JPEG into RGB pixels.
  // (Previously read raw JPEG bytes as pixels → the model ran on noise.)
  return decodeJpegToSquareCHW(b64, targetSize);
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  center: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: s(Spacing.lg),
    paddingBottom: s(Spacing.md),
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
  },
  modeSelector: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: s(Radius.full),
    padding: s(2),
    gap: s(4),
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    paddingVertical: s(6),
    borderRadius: s(Radius.full),
  },
  modeTabActive: {
    backgroundColor: Colors.primary,
  },
  modeTabText: {
    fontSize: s(11),
    fontFamily: FontFamily.bold,
    color: 'rgba(255,255,255,0.7)',
  },
  modeTabActiveText: {
    color: Colors.onPrimary,
  },
  backBtn: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(Spacing.md),
    marginTop: s(4),
  },
  titleArea: { flex: 1 },
  title: {
    fontSize: s(14),
    fontFamily: FontFamily.bold,
    color: Colors.surface,
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(4),
    gap: s(6),
  },
  recDot: {
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    backgroundColor: Colors.error,
  },
  recText: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: 'rgba(255,255,255,0.8)',
  },
  legendRow: {
    flexDirection: 'column',
    gap: s(4),
    alignItems: 'flex-end',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  legendDot: {
    width: s(8),
    height: s(8),
    borderRadius: s(4),
  },
  legendText: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: Colors.surface,
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: s(Spacing.xl),
    alignItems: 'center',
    gap: s(Spacing.md),
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingTop: s(Spacing.md),
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(Spacing.sm),
  },
  loadingText: {
    fontSize: s(14),
    fontFamily: FontFamily.body,
    color: Colors.surface,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(Spacing.sm),
    backgroundColor: Colors.primary,
    paddingHorizontal: s(32),
    paddingVertical: s(14),
    borderRadius: s(Radius.full),
  },
  stopBtn: {
    backgroundColor: Colors.error,
  },
  startBtnText: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },
  stopBtnText: {
    color: Colors.surface,
  },
  summaryCard: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: s(Radius.md),
    paddingHorizontal: s(Spacing.lg),
    paddingVertical: s(Spacing.sm),
    gap: s(6),
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    width: '100%',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  confirmedQueenRow: {
    backgroundColor: 'rgba(255, 215, 0, 0.15)',
    paddingHorizontal: s(8),
    paddingVertical: s(6),
    borderRadius: s(4),
    borderWidth: 1,
    borderColor: Colors.secondary,
    width: '100%',
  },
  confirmedQueenText: {
    color: Colors.secondary,
    fontFamily: FontFamily.bold,
  },
  summaryText: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.surface,
  },
  permText: {
    fontSize: s(16),
    fontFamily: FontFamily.body,
    color: Colors.onSurface,
    textAlign: 'center',
    marginBottom: s(20),
  },
  permBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: s(32),
    paddingVertical: s(14),
    borderRadius: s(Radius.full),
  },
  permBtnText: {
    fontSize: s(15),
    fontFamily: FontFamily.bold,
    color: Colors.onPrimary,
  },
  errorDetail: {
    fontSize: s(12),
    fontFamily: 'monospace',
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginBottom: s(12),
  },
  errorHint: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
    marginTop: s(8),
  },

  /* Grid Layout (Queen Place Mode) */
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderStyle: 'dashed',
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderStyle: 'dashed',
  },
  gridActiveHighlight: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 149, 0, 0.25)',
    borderWidth: 1.5,
    borderColor: Colors.secondary,
  },
  gridLabel: {
    position: 'absolute',
    color: 'rgba(255, 255, 255, 0.4)',
    fontSize: s(12),
    fontFamily: FontFamily.bold,
  },

  /* Target Frame Bracket (Frame Analysis Mode) */
  frameTargetArea: {
    position: 'absolute',
    left: '10%',
    top: '25%',
    width: '80%',
    height: '50%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bracket: {
    position: 'absolute',
    width: s(24),
    height: s(24),
    borderColor: Colors.primary,
  },
  bracketTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
  },
  bracketTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
  },
  bracketBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
  },
  bracketBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
  },
  frameTargetLabel: {
    color: Colors.primary,
    fontSize: s(11),
    fontFamily: FontFamily.bold,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: s(8),
    paddingVertical: s(4),
    borderRadius: s(4),
    letterSpacing: 1,
  },

  /* Stats Overlay */
  frameStatsContainer: {
    width: '100%',
    gap: s(4),
  },
  frameStatsTitle: {
    fontSize: s(14),
    fontFamily: FontFamily.bold,
    color: Colors.primary,
    marginBottom: s(4),
  },
  frameStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: s(2),
  },
  frameStatLabel: {
    fontSize: s(12),
    fontFamily: FontFamily.body,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  frameStatValue: {
    fontSize: s(12),
    fontFamily: FontFamily.bold,
    color: Colors.surface,
  },
  progressBarBg: {
    height: s(6),
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: s(Radius.full),
    marginTop: s(4),
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: s(Radius.full),
  },

  /* Composition Section */
  compositionContainer: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingTop: s(8),
    marginTop: s(4),
    gap: s(6),
  },
  compositionTitle: {
    fontSize: s(12),
    fontFamily: FontFamily.bold,
    color: 'rgba(255, 255, 255, 0.7)',
    marginBottom: s(2),
  },
  compItem: {
    gap: s(3),
  },
  compHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  compLabel: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: 'rgba(255, 255, 255, 0.65)',
  },
  compValue: {
    fontSize: s(11),
    fontFamily: FontFamily.bold,
    color: Colors.surface,
  },
  compBarBg: {
    height: s(4),
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: s(Radius.full),
    overflow: 'hidden',
  },
  compBarFill: {
    height: '100%',
    borderRadius: s(Radius.full),
  },

  /* Queen Place Card Specifics */
  queenPlaceCard: {
    width: '100%',
    gap: s(4),
  },
  queenSectorHint: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: 'rgba(255, 255, 255, 0.6)',
    marginTop: s(2),
    paddingLeft: s(20),
  },
});
