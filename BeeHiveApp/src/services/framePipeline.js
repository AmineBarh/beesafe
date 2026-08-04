/**
 * framePipeline.js
 *
 * Two-stage on-device beehive frame analysis pipeline.
 *
 * Stage 1: stage1_heatmap.onnx — U-Net cell-center detector
 *   Input: [1, 3, 512, 512]  Output: [1, 1, 128, 128] logits (stride 4)
 *   Tiles the image with 25% overlap, finds local-max peaks > threshold.
 *
 * Stage 2: stage2_classifier.onnx — cell-type classifier
 *   Input: [N, 3, 64, 64]  Output: [N, 7] logits
 *   Classifies each detected cell center into 7 classes (drop Background).
 *
 * Self-calibrating: d = median nearest-neighbor distance between detected peaks.
 * No external calibration file needed.
 *
 * See: BeeSafe_FrameAnalysis_Deployment.md for full specification.
 */

// ── Constants from pipeline_meta.json ─────────────────────────────────────────

const TILE = 512;
const STRIDE = 384;            // 25% overlap (512 * 0.75)
const HM_SIZE = 128;           // heatmap output spatial size
const HM_STRIDE = 4;           // TILE / HM_SIZE
const PEAK_THRESH = 0.08;      // minimum sigmoid value for a peak
                               // gold sweep: 0.08 → R=0.87, F1=0.50 (best recall/precision balance)
                               // 0.11 under-detects (~25% coverage); 0.05 = max recall, more duplicates
const NMS_FRAC = 0.3;          // NMS radius = 0.3 * d
const PATCH_SIZE = 64;         // stage2 classifier input
const BG_CLASS = 6;            // Background class index (to drop)

const CELL_NAMES = [
  'CappedHoney',
  'CappedWorkerBrood',
  'EmptyComb',
  'Pollen',
  'UncappedNectar',
  'UncappedWorkerLarva',
];

// French labels for display
const CELL_LABELS_FR = [
  'Miel operculé',
  'Couvain operculé',
  'Cellules vides',
  'Pollen',
  'Nectar non-operculé',
  'Larve ouvrière',
];

// Display colors per class
const CELL_COLORS = [
  '#FFD700', // CappedHoney — amber
  '#FF6B35', // CappedWorkerBrood — orange-red
  '#B0BEC5', // EmptyComb — grey-blue
  '#A8D5A2', // Pollen — sage green
  '#87CEEB', // UncappedNectar — sky blue
  '#DDA0DD', // UncappedWorkerLarva — plum
];

import { Asset } from 'expo-asset';
import { Platform } from 'react-native';

// ── Session management ────────────────────────────────────────────────────────

let stage1Session = null;
let stage2Session = null;
let _InferenceSession = null;
let _Tensor = null;

/**
 * Load both ONNX model sessions. Call once at mount.
 * Accepts the onnxruntime-react-native module (lazy import from the screen).
 */
export async function loadModels(ort) {
  _InferenceSession = ort.InferenceSession || ort.default?.InferenceSession;
  _Tensor = ort.Tensor || ort.default?.Tensor;

  const stage1Asset = require('../../assets/stage1_heatmap.onnx');
  const stage2Asset = require('../../assets/stage2_classifier.onnx');

  const asset1 = Asset.fromModule(stage1Asset);
  const asset2 = Asset.fromModule(stage2Asset);

  await Promise.all([
    asset1.downloaded ? Promise.resolve() : asset1.downloadAsync(),
    asset2.downloaded ? Promise.resolve() : asset2.downloadAsync(),
  ]);

  const source1 = Platform.OS === 'web'
    ? (asset1.uri || asset1.localUri)
    : (asset1.localUri || asset1.uri || stage1Asset);

  const source2 = Platform.OS === 'web'
    ? (asset2.uri || asset2.localUri)
    : (asset2.localUri || asset2.uri || stage2Asset);

  const sessionOptions = {
    intraOpNumThreads: Platform.OS === 'web' ? 1 : 4,
    executionMode: 'sequential',
  };

  try {
    stage1Session = await _InferenceSession.create(source1, sessionOptions);
  } catch (e1) {
    console.warn('[FramePipeline] Failed stage1 load with options, retrying default:', e1?.message);
    stage1Session = await _InferenceSession.create(source1);
  }

  try {
    stage2Session = await _InferenceSession.create(source2, sessionOptions);
  } catch (e2) {
    console.warn('[FramePipeline] Failed stage2 load with options, retrying default:', e2?.message);
    stage2Session = await _InferenceSession.create(source2);
  }
}

export function modelsReady() {
  return stage1Session !== null && stage2Session !== null;
}

export function disposeModels() {
  // ORT RN sessions don't expose a dispose method; let GC handle it.
  stage1Session = null;
  stage2Session = null;
}

// ── Exported constants for the screen ─────────────────────────────────────────

export { CELL_NAMES, CELL_LABELS_FR, CELL_COLORS };

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Analyze a full beehive frame image.
 *
 * @param {Float32Array} pixels — RGB / 255.0, CHW layout, shape [3, H, W]
 * @param {number} W — image width
 * @param {number} H — image height
 * @returns {{ composition: Record<string, number>, centers: {x:number,y:number,cls:number,score:number}[], totalApprox: number }}
 */
export async function analyzeFrame(pixels, W, H) {
  if (!stage1Session || !stage2Session) {
    throw new Error('Models not loaded. Call loadModels() first.');
  }

  // ── Stage 1: tile → heatmap → peaks ─────────────────────────────────────
  const allPeaks = [];

  for (let y0 = 0; y0 < H; y0 += STRIDE) {
    for (let x0 = 0; x0 < W; x0 += STRIDE) {
      const tile = extractTile(pixels, W, H, x0, y0);
      const hm = await runStage1(tile);
      const peaks = extractPeaks(hm, x0, y0);
      allPeaks.push(...peaks);
    }
  }

  if (allPeaks.length === 0) {
    return {
      composition: {},
      centers: [],
      totalApprox: 0,
    };
  }

  // ── Self-calibrating cell size ──────────────────────────────────────────
  const d = medianNearestNeighbor(allPeaks);
  const kept = pointNMS(allPeaks, d * NMS_FRAC);

  if (kept.length === 0) {
    return {
      composition: {},
      centers: [],
      totalApprox: 0,
    };
  }

  // ── Stage 2: classify each cell ─────────────────────────────────────────
  const labels = await runStage2Batch(kept, pixels, W, H, d);

  // Drop Background, build typed centers
  const typed = [];
  for (let i = 0; i < kept.length; i++) {
    if (labels[i] < BG_CLASS) {
      typed.push({ x: kept[i].x, y: kept[i].y, cls: labels[i], score: kept[i].score });
    }
  }

  // ── Build composition percentages ───────────────────────────────────────
  const counts = new Array(6).fill(0);
  typed.forEach(p => counts[p.cls]++);
  const total = counts.reduce((a, b) => a + b, 0);

  const composition = {};
  CELL_NAMES.forEach((nm, i) => {
    if (counts[i] > 0) {
      composition[nm] = Math.round(100 * counts[i] / total);
    } else {
      composition[nm] = 0;
    }
  });

  return {
    composition,
    centers: typed,
    totalApprox: total,
  };
}

// ── Stage 1 helpers ───────────────────────────────────────────────────────────

/**
 * Extract a 512×512 tile from the full CHW image, zero-padding if needed.
 * Input pixels: Float32Array, CHW, shape [3, H, W].
 */
function extractTile(pixels, W, H, x0, y0) {
  const tile = new Float32Array(3 * TILE * TILE); // zero-filled (padding)

  for (let c = 0; c < 3; c++) {
    for (let ty = 0; ty < TILE; ty++) {
      const srcY = y0 + ty;
      if (srcY >= H) break; // past bottom edge → leave as zero-pad
      for (let tx = 0; tx < TILE; tx++) {
        const srcX = x0 + tx;
        if (srcX >= W) break; // past right edge → leave as zero-pad
        tile[c * TILE * TILE + ty * TILE + tx] = pixels[c * H * W + srcY * W + srcX];
      }
    }
  }

  return tile;
}

/**
 * Run stage1 model on a single tile. Returns 128×128 sigmoid probabilities.
 */
async function runStage1(tileData) {
  const inputTensor = new _Tensor('float32', tileData, [1, 3, TILE, TILE]);
  const feeds = { [stage1Session.inputNames[0]]: inputTensor };
  const results = await stage1Session.run(feeds);
  const output = results[stage1Session.outputNames[0]];
  const logits = Array.from(output.data);

  // Apply sigmoid
  const probs = new Float32Array(HM_SIZE * HM_SIZE);
  for (let i = 0; i < logits.length; i++) {
    probs[i] = 1.0 / (1.0 + Math.exp(-logits[i]));
  }

  return probs;
}

/**
 * Extract peaks from a 128×128 heatmap using 3×3 local-max filter.
 * Returns peaks in full-image pixel coordinates.
 */
function extractPeaks(hm, tileX0, tileY0) {
  const peaks = [];

  for (let r = 1; r < HM_SIZE - 1; r++) {
    for (let c = 1; c < HM_SIZE - 1; c++) {
      const val = hm[r * HM_SIZE + c];
      if (val <= PEAK_THRESH) continue;

      // Check if local maximum in 3×3 neighborhood
      let isMax = true;
      for (let dr = -1; dr <= 1 && isMax; dr++) {
        for (let dc = -1; dc <= 1 && isMax; dc++) {
          if (dr === 0 && dc === 0) continue;
          if (hm[(r + dr) * HM_SIZE + (c + dc)] > val) {
            isMax = false;
          }
        }
      }

      if (isMax) {
        // Heatmap pixel (r, c) → tile pixel (c * stride, r * stride)
        // Then add tile origin for full-image coords
        peaks.push({
          x: tileX0 + c * HM_STRIDE,
          y: tileY0 + r * HM_STRIDE,
          score: val,
        });
      }
    }
  }

  return peaks;
}

// ── Self-calibrating cell size ────────────────────────────────────────────────

/**
 * Compute the median nearest-neighbor distance between peaks.
 * This is the self-calibrating cell size "d".
 */
function dedup(peaks, radius) {
  const r2 = radius * radius;
  const kept = [];
  for (const p of peaks) {
    let dup = false;
    for (const k of kept) {
      const dx = p.x - k.x;
      const dy = p.y - k.y;
      if (dx * dx + dy * dy < r2) { dup = true; break; }
    }
    if (!dup) kept.push(p);
  }
  return kept;
}

function medianNearestNeighbor(peaks) {
  // Pre-dedup at 5 px to collapse tile-overlap duplicates that would yield d ≈ 0.
  const pts = dedup(peaks, 5);
  if (pts.length < 2) return 30;

  const nnDists = [];
  for (let i = 0; i < pts.length; i++) {
    let minDist = Infinity;
    for (let j = 0; j < pts.length; j++) {
      if (i === j) continue;
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < minDist) minDist = dist;
    }
    if (minDist > 0) nnDists.push(minDist);
  }

  if (nnDists.length === 0) return 30;
  nnDists.sort((a, b) => a - b);
  const mid = Math.floor(nnDists.length / 2);
  return nnDists.length % 2 === 0
    ? (nnDists[mid - 1] + nnDists[mid]) / 2
    : nnDists[mid];
}

// ── Point NMS ─────────────────────────────────────────────────────────────────

/**
 * Point-based NMS: sort by score descending, discard any peak within
 * `radius` of a kept higher-scoring peak.
 */
function pointNMS(peaks, radius) {
  const sorted = [...peaks].sort((a, b) => b.score - a.score);
  const kept = [];
  const r2 = radius * radius;

  for (const p of sorted) {
    let suppressed = false;
    for (const k of kept) {
      const dx = p.x - k.x;
      const dy = p.y - k.y;
      if (dx * dx + dy * dy < r2) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(p);
  }

  return kept;
}

// ── Stage 2 helpers ───────────────────────────────────────────────────────────

/**
 * Extract a square patch of side ~3*d around (cx, cy), resize to 64×64.
 * Returns Float32Array in CHW layout, RGB / 255 (already normalized in pixels).
 */
function extractPatch(pixels, W, H, cx, cy, d) {
  const patchSide = Math.round(3 * d);
  const halfSide = Math.floor(patchSide / 2);
  const x0 = cx - halfSide;
  const y0 = cy - halfSide;

  const patch = new Float32Array(3 * PATCH_SIZE * PATCH_SIZE);

  for (let c = 0; c < 3; c++) {
    for (let py = 0; py < PATCH_SIZE; py++) {
      // Map patch pixel to source pixel (nearest-neighbor resize)
      const srcY = Math.min(H - 1, Math.max(0, y0 + Math.round(py * patchSide / PATCH_SIZE)));
      for (let px = 0; px < PATCH_SIZE; px++) {
        const srcX = Math.min(W - 1, Math.max(0, x0 + Math.round(px * patchSide / PATCH_SIZE)));
        patch[c * PATCH_SIZE * PATCH_SIZE + py * PATCH_SIZE + px] =
          pixels[c * H * W + srcY * W + srcX];
      }
    }
  }

  return patch;
}

/**
 * Classify all detected centers in batches.
 * Stage2 supports dynamic batch [N, 3, 64, 64].
 * Returns array of class indices (0–6).
 */
async function runStage2Batch(centers, pixels, W, H, d) {
  const N = centers.length;
  if (N === 0) return [];

  // Process in batches to avoid OOM on very large frames
  const BATCH_SIZE = 128;
  const allLabels = [];

  for (let batchStart = 0; batchStart < N; batchStart += BATCH_SIZE) {
    const batchEnd = Math.min(N, batchStart + BATCH_SIZE);
    const batchN = batchEnd - batchStart;

    const batchData = new Float32Array(batchN * 3 * PATCH_SIZE * PATCH_SIZE);

    for (let i = 0; i < batchN; i++) {
      const center = centers[batchStart + i];
      const patch = extractPatch(pixels, W, H, center.x, center.y, d);
      batchData.set(patch, i * 3 * PATCH_SIZE * PATCH_SIZE);
    }

    const inputTensor = new _Tensor('float32', batchData, [batchN, 3, PATCH_SIZE, PATCH_SIZE]);
    const feeds = { [stage2Session.inputNames[0]]: inputTensor };
    const results = await stage2Session.run(feeds);
    const output = results[stage2Session.outputNames[0]];
    const logits = Array.from(output.data);

    const numClasses = 7;
    for (let i = 0; i < batchN; i++) {
      let bestClass = 0;
      let bestVal = -Infinity;
      for (let c = 0; c < numClasses; c++) {
        const val = logits[i * numClasses + c];
        if (val > bestVal) {
          bestVal = val;
          bestClass = c;
        }
      }
      allLabels.push(bestClass);
    }
  }

  return allLabels;
}
