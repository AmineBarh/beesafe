/**
 * jpegDecode.js — CORRECT base64-JPEG → Float32 tensor decoding for native.
 *
 * Why this exists: the previous native path read the raw JPEG *file bytes*
 * (`uint8[i % len]`) as if they were RGB pixel values. JPEG bytes are
 * DCT-compressed / entropy-coded — reading them as pixels feeds the models
 * pure noise. Detection and frame analysis were effectively random on device.
 *
 * jpeg-js actually decodes the JPEG into RGBA pixels (already a dependency).
 * Works on Android/iOS (pure JS). On web the callers keep the canvas path.
 */
import jpeg from 'jpeg-js';

// base64 → the JPEG *file* bytes (this part was always correct)
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(256);
for (let i = 0; i < B64_CHARS.length; i++) B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;

export function base64ToUint8Array(b64) {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const len = clean.length;
  const outLen = Math.floor((len * 3) / 4);
  const bytes = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const b0 = B64_LOOKUP[clean.charCodeAt(i)];
    const b1 = B64_LOOKUP[clean.charCodeAt(i + 1)];
    const b2 = B64_LOOKUP[clean.charCodeAt(i + 2)];
    const b3 = B64_LOOKUP[clean.charCodeAt(i + 3)];
    bytes[p++] = (b0 << 2) | (b1 >> 4);
    if (p < outLen) bytes[p++] = ((b1 & 15) << 4) | (b2 >> 2);
    if (p < outLen) bytes[p++] = ((b2 & 3) << 6) | (b3 & 63);
  }
  return bytes;
}

/**
 * Decode a base64 JPEG to a full-resolution CHW Float32 tensor (RGB / 255).
 * Optionally downscale so the long side ≤ maxSide (big perf win: fewer tiles).
 *
 * @returns {{ pixels: Float32Array, width: number, height: number }}
 */
export function decodeJpegToCHW(base64, { maxSide = 0 } = {}) {
  const jpegBytes = base64ToUint8Array(base64);
  const raw = jpeg.decode(jpegBytes, { useTArray: true }); // { width, height, data:RGBA }
  const srcW = raw.width, srcH = raw.height, src = raw.data;

  // Decide output size (downscale keeping aspect ratio)
  let W = srcW, H = srcH;
  if (maxSide > 0 && Math.max(srcW, srcH) > maxSide) {
    const scale = maxSide / Math.max(srcW, srcH);
    W = Math.max(1, Math.round(srcW * scale));
    H = Math.max(1, Math.round(srcH * scale));
  }

  const plane = W * H;
  const out = new Float32Array(3 * plane);
  for (let y = 0; y < H; y++) {
    const sy = W === srcW ? y : Math.min(srcH - 1, Math.floor((y * srcH) / H));
    for (let x = 0; x < W; x++) {
      const sx = W === srcW ? x : Math.min(srcW - 1, Math.floor((x * srcW) / W));
      const si = (sy * srcW + sx) * 4; // RGBA
      const di = y * W + x;
      out[di] = src[si] / 255;                 // R plane
      out[plane + di] = src[si + 1] / 255;     // G plane
      out[2 * plane + di] = src[si + 2] / 255; // B plane
    }
  }
  return { pixels: out, width: W, height: H };
}

/**
 * Decode a base64 JPEG to a fixed square CHW Float32 tensor (stretch resize),
 * matching the web canvas path used by the YOLO detector.
 *
 * @returns {Float32Array} length 3*size*size
 */
export function decodeJpegToSquareCHW(base64, size) {
  const jpegBytes = base64ToUint8Array(base64);
  const raw = jpeg.decode(jpegBytes, { useTArray: true });
  const srcW = raw.width, srcH = raw.height, src = raw.data;
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / size));
      const si = (sy * srcW + sx) * 4;
      const di = y * size + x;
      out[di] = src[si] / 255;
      out[plane + di] = src[si + 1] / 255;
      out[2 * plane + di] = src[si + 2] / 255;
    }
  }
  return out;
}
