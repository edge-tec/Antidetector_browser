// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Canvas Injection Script Builder
// Safe, deterministic noise without breaking WebGL or canvas exports
// ──────────────────────────────────────────────────────────────────

import { CanvasFingerprint } from '../../../fingerprint/types'

export function buildCanvasScript(canvas: CanvasFingerprint): string {
  if (canvas.mode === 'off') {
    return '// Canvas protection: OFF'
  }

  if (canvas.mode === 'block') {
    return `
// ═══ Canvas Block ═══
(function() {
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function() {
    return 'data:image/png;base64,';
  };

  const origToBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function(callback) {
    if (typeof callback === 'function') {
      callback(new Blob([], { type: 'image/png' }));
    }
  };
})();`
  }

  // Noise mode — strictly deterministic per-profile AND per-canvas call (passes repeat-read & CreepJS consistency checks)
  return `
// ═══ Canvas Deterministic Noise (Seed: ${canvas.noiseSeed}) ═══
(function() {
  'use strict';
  const cloak = typeof __cloakFunction === 'function' ? __cloakFunction : function(f) { return f; };
  const SEED = ${canvas.noiseSeed} | 0;

  function mulberry32(seed) {
    return function() {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Deterministic noise: re-seeded from SEED + canvas dimensions so identical canvases ALWAYS yield the exact same hash
  function applyDeterministicNoise(data, w, h) {
    if (!data || data.length === 0) return data;
    const localSeed = (SEED ^ Math.imul(w | 0, 374761393) ^ Math.imul(h | 0, 668265263)) | 0;
    const rng = mulberry32(localSeed);
    const pixelCount = data.length >>> 2;
    const step = Math.max(1, Math.floor(pixelCount / 360));
    for (let p = 0; p < pixelCount; p += step) {
      const idx = p << 2;
      // Only perturb non-transparent pixels so alpha masks / text antialiasing stay realistic
      if (data[idx + 3] === 0) continue;
      const ch = Math.floor(rng() * 3); // R, G, or B
      const delta = rng() < 0.5 ? -1 : 1;
      const v = data[idx + ch];
      data[idx + ch] = v === 0 ? 1 : (v === 255 ? 254 : v + delta);
    }
    return data;
  }

  const origGetImageData = (typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype.getImageData)
    ? CanvasRenderingContext2D.prototype.getImageData
    : null;

  if (origGetImageData) {
    CanvasRenderingContext2D.prototype.getImageData = cloak(function(sx, sy, sw, sh) {
      const imageData = origGetImageData.apply(this, arguments);
      if (sw > 32 && sh > 32 && imageData && imageData.data && imageData.data.length > 4096) {
        applyDeterministicNoise(imageData.data, imageData.width || sw, imageData.height || sh);
      }
      return imageData;
    }, 'getImageData');
  }

  // Clone-and-noise helper for toDataURL / toBlob so visible canvas pixels stay untouched and outputs match getImageData
  function makeNoisedClone(canvasEl) {
    try {
      const w = canvasEl.width | 0;
      const h = canvasEl.height | 0;
      if (w <= 32 || h <= 32 || w * h > 4194304) return null;
      const ctx2d = canvasEl.getContext && canvasEl.getContext('2d');
      if (!ctx2d || !origGetImageData) return null;
      const imgData = origGetImageData.call(ctx2d, 0, 0, w, h);
      if (!imgData || !imgData.data || imgData.data.length <= 4096) return null;
      applyDeterministicNoise(imgData.data, w, h);
      const clone = document.createElement('canvas');
      clone.width = w;
      clone.height = h;
      const cloneCtx = clone.getContext('2d');
      if (!cloneCtx) return null;
      cloneCtx.putImageData(imgData, 0, 0);
      return clone;
    } catch (e) {
      return null;
    }
  }

  if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype.toDataURL) {
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = cloak(function() {
      const clone = makeNoisedClone(this);
      return origToDataURL.apply(clone || this, arguments);
    }, 'toDataURL');
  }

  if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype.toBlob) {
    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = cloak(function() {
      const clone = makeNoisedClone(this);
      return origToBlob.apply(clone || this, arguments);
    }, 'toBlob');
  }
})();`
}
