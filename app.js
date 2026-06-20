/* =====================================================================
   dotter — dithering + halftone image studio (client-side, no server)
   A web reimagining of the "Dithertone Pro" workflow.
   All processing happens in the browser via Canvas. Nothing is uploaded.
   ===================================================================== */
'use strict';

/* ----------------------------------------------------------------------
   0. Small helpers
---------------------------------------------------------------------- */
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const clampIdx = (n, levels) => (n < 0 ? 0 : n > levels - 1 ? levels - 1 : n);

function normalizeHex(h) {
  if (typeof h !== 'string') return '#000000';
  h = h.trim();
  if (h[0] !== '#') h = '#' + h;
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  if (!/^#[0-9a-fA-F]{6}$/.test(h)) return '#000000';
  return h.toLowerCase();
}
function hexToRgb(h) {
  h = normalizeHex(h);
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
function rgbToHex(r, g, b) {
  const t = (v) => clamp255(Math.round(v)).toString(16).padStart(2, '0');
  return '#' + t(r) + t(g) + t(b);
}
function baseName(name) {
  return (name || 'image').replace(/\.[^.]+$/, '');
}
function toast(msg, kind) {
  const wrap = $('toasts');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

/* ----------------------------------------------------------------------
   1. Palettes (built-in)
---------------------------------------------------------------------- */
const PALETTES = {
  bw: ['#000000', '#ffffff'],
  gray4: ['#000000', '#555555', '#aaaaaa', '#ffffff'],
  gray8: ['#000000', '#242424', '#484848', '#6d6d6d', '#919191', '#b6b6b6', '#dadada', '#ffffff'],
  gameboy: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  cga: ['#000000', '#55ffff', '#ff55ff', '#ffffff'],
  c64: ['#000000', '#ffffff', '#883932', '#67b6bd', '#8b5429', '#574200', '#b86962', '#505050',
        '#9f9f9f', '#94e089', '#7869c4', '#677720', '#b8c76f', '#6f4f25', '#433900', '#6c5eb5'],
  pico8: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
          '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'],
  sweetie16: ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179',
              '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57'],
  sepia: ['#2b1a0e', '#5b3a1e', '#8a5a33', '#b98a5a', '#dcb78c', '#f3e3c8'],
  risograph: ['#000000', '#0078bf', '#ff48b0', '#ffe800', '#00a95c', '#ffffff'],
  pastel: ['#2e2440', '#726a95', '#a0c1b8', '#cfe0c3', '#f4f0bb', '#ff9aa2'],
  vibrant: ['#000000', '#ff2d55', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#ffffff'],
  amber: ['#0a0700', '#ffb000'],
  green: ['#001100', '#33ff66'],
  blueprint: ['#0a2a5e', '#cfe3ff'],
  cmyk: ['#000000', '#00aeef', '#ec008c', '#fff200', '#ffffff'],
};
const PALETTE_LABELS = {
  bw: 'Black & White', gray4: 'Grayscale 4', gray8: 'Grayscale 8', gameboy: 'Game Boy',
  cga: 'CGA', c64: 'Commodore 64', pico8: 'PICO-8', sweetie16: 'Sweetie 16', sepia: 'Sepia',
  risograph: 'Risograph', pastel: 'Pastel', vibrant: 'Vibrant', amber: 'Amber CRT',
  green: 'Green CRT', blueprint: 'Blueprint', cmyk: 'CMYK',
};

/* ----------------------------------------------------------------------
   2. Dithering algorithms
---------------------------------------------------------------------- */
// Error-diffusion kernels: pts = [dx, dy, weight] (dx relative to scan direction)
const ED = {
  'floyd-steinberg': { div: 16, pts: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] },
  'false-floyd': { div: 8, pts: [[1, 0, 3], [0, 1, 3], [1, 1, 2]] },
  'jarvis': { div: 48, pts: [[1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5], [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1]] },
  'stucki': { div: 42, pts: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]] },
  'atkinson': { div: 8, pts: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] },
  'burkes': { div: 32, pts: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2]] },
  'sierra3': { div: 32, pts: [[1, 0, 5], [2, 0, 3], [-2, 1, 2], [-1, 1, 4], [0, 1, 5], [1, 1, 4], [2, 1, 2], [-1, 2, 2], [0, 2, 3], [1, 2, 2]] },
  'sierra2': { div: 16, pts: [[1, 0, 4], [2, 0, 3], [-2, 1, 1], [-1, 1, 2], [0, 1, 3], [1, 1, 2], [2, 1, 1]] },
  'sierra-lite': { div: 4, pts: [[1, 0, 2], [-1, 1, 1], [0, 1, 1]] },
  'stevenson-arce': { div: 200, pts: [[2, 0, 32], [-3, 1, 12], [-1, 1, 26], [1, 1, 30], [3, 1, 16], [-2, 2, 12], [0, 2, 26], [2, 2, 12], [-3, 3, 5], [-1, 3, 12], [1, 3, 12], [3, 3, 5]] },
  'fan': { div: 16, pts: [[1, 0, 7], [-2, 1, 1], [-1, 1, 3], [0, 1, 5]] },
  'shiau-fan': { div: 8, pts: [[1, 0, 4], [-2, 1, 1], [-1, 1, 1], [0, 1, 2]] },
  'shiau-fan2': { div: 16, pts: [[1, 0, 8], [-3, 1, 1], [-2, 1, 1], [-1, 1, 2], [0, 1, 4]] },
  'simple-2d': { div: 2, pts: [[1, 0, 1], [0, 1, 1]] },
  'simple-1d': { div: 1, pts: [[1, 0, 1]] },
};

// Ordered (threshold-matrix) dithers
function bayer(n) {
  if (n === 1) return [[0]];
  const s = bayer(n / 2), h = n / 2, m = [];
  for (let y = 0; y < n; y++) {
    m[y] = [];
    for (let x = 0; x < n; x++) {
      const add = y < h ? (x < h ? 0 : 2) : (x < h ? 3 : 1);
      m[y][x] = 4 * s[y % h][x % h] + add;
    }
  }
  return m;
}
function flat(mat) {
  const n = mat.length, out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[y * n + x] = mat[y][x];
  return out;
}
const CLUSTER4 = [12, 5, 6, 13, 4, 0, 1, 7, 11, 3, 2, 8, 15, 10, 9, 14];
const LINES4 = (() => { const a = new Float32Array(16); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) a[y * 4 + x] = y * 4 + ((x + y) % 4 === 0 ? 0 : 0); return a; })();
// horizontal-line screen: threshold depends mostly on row
const LINES = new Float32Array([0, 0, 0, 0, 8, 8, 8, 8, 4, 4, 4, 4, 12, 12, 12, 12]);

const ORDERED = {
  'bayer2': { m: 2, matrix: flat(bayer(2)) },
  'bayer4': { m: 4, matrix: flat(bayer(4)) },
  'bayer8': { m: 8, matrix: flat(bayer(8)) },
  'bayer16': { m: 16, matrix: flat(bayer(16)) },
  'cluster4': { m: 4, matrix: new Float32Array(CLUSTER4) },
  'lines4': { m: 4, matrix: LINES },
};

// Master algorithm registry used by the UI <select>
const ALGORITHMS = [
  { id: 'floyd-steinberg', label: 'Floyd–Steinberg', group: 'Error Diffusion', type: 'ed' },
  { id: 'false-floyd', label: 'False Floyd–Steinberg', group: 'Error Diffusion', type: 'ed' },
  { id: 'jarvis', label: 'Jarvis–Judice–Ninke', group: 'Error Diffusion', type: 'ed' },
  { id: 'stucki', label: 'Stucki', group: 'Error Diffusion', type: 'ed' },
  { id: 'atkinson', label: 'Atkinson', group: 'Error Diffusion', type: 'ed' },
  { id: 'burkes', label: 'Burkes', group: 'Error Diffusion', type: 'ed' },
  { id: 'sierra3', label: 'Sierra (3-row)', group: 'Error Diffusion', type: 'ed' },
  { id: 'sierra2', label: 'Sierra (2-row)', group: 'Error Diffusion', type: 'ed' },
  { id: 'sierra-lite', label: 'Sierra Lite', group: 'Error Diffusion', type: 'ed' },
  { id: 'stevenson-arce', label: 'Stevenson–Arce', group: 'Error Diffusion', type: 'ed' },
  { id: 'fan', label: 'Fan', group: 'Error Diffusion', type: 'ed' },
  { id: 'shiau-fan', label: 'Shiau–Fan', group: 'Error Diffusion', type: 'ed' },
  { id: 'shiau-fan2', label: 'Shiau–Fan 2', group: 'Error Diffusion', type: 'ed' },
  { id: 'simple-2d', label: 'Simple 2D', group: 'Error Diffusion', type: 'ed' },
  { id: 'simple-1d', label: 'Simple 1D', group: 'Error Diffusion', type: 'ed' },
  { id: 'bayer2', label: 'Bayer 2×2', group: 'Ordered', type: 'ordered' },
  { id: 'bayer4', label: 'Bayer 4×4', group: 'Ordered', type: 'ordered' },
  { id: 'bayer8', label: 'Bayer 8×8', group: 'Ordered', type: 'ordered' },
  { id: 'bayer16', label: 'Bayer 16×16', group: 'Ordered', type: 'ordered' },
  { id: 'cluster4', label: 'Clustered Dot 4×4', group: 'Ordered', type: 'ordered' },
  { id: 'lines4', label: 'Line Screen', group: 'Ordered', type: 'ordered' },
  { id: 'threshold', label: 'Threshold (none)', group: 'Basic', type: 'threshold' },
  { id: 'random', label: 'Random Noise', group: 'Basic', type: 'random' },
];
const ALGO_BY_ID = {};
ALGORITHMS.forEach((a) => {
  ALGO_BY_ID[a.id] = a;
  if (a.type === 'ed') a.kernel = ED[a.id];
  if (a.type === 'ordered') { a.matrix = ORDERED[a.id].matrix; a.m = ORDERED[a.id].m; }
});

/* ----------------------------------------------------------------------
   3. Defaults + look presets
---------------------------------------------------------------------- */
const DEFAULTS = {
  mode: 'mono',
  algorithm: 'floyd-steinberg',
  serpentine: true,
  pixelSize: 4,
  resample: 'smooth',
  invert: false,
  // adjustments
  brightness: 0, contrast: 0, saturation: 0, blur: 0, sharpen: 0, noise: 0, denoise: 0,
  // mono
  inkColor: '#13110f', paperColor: '#f4f1ea', threshold: 0,
  // tonal
  tonalLevels: 3,
  tonalColors: ['#13042a', '#5b2bc9', '#c44bd8', '#ff9ec4', '#ffe3c2', '#fff9f0', '#ffffff', '#ffffff'],
  // indexed
  palettePreset: 'gameboy', paletteSize: 8, palette: PALETTES.gameboy.slice(),
  // rgb
  rgbBits: 2,
  // halftone
  halftoneShape: 'circle', halftoneCell: 6, halftoneAngle: 45,
  halftoneColorMode: 'mono', halftoneInk: '#111111', halftonePaper: '#ffffff',
  // export
  exportFormat: 'png', exportScale: 1,
};

const PRESETS = {
  'classic-mono': { mode: 'mono', algorithm: 'floyd-steinberg', pixelSize: 3, inkColor: '#13110f', paperColor: '#f4f1ea', contrast: 8 },
  'gothic-atkinson': { mode: 'mono', algorithm: 'atkinson', pixelSize: 3, inkColor: '#0a0a0a', paperColor: '#efe9da', contrast: 18, brightness: -4 },
  'newsprint': { mode: 'halftone', halftoneShape: 'circle', halftoneAngle: 45, halftoneCell: 5, halftoneColorMode: 'mono', halftoneInk: '#111111', halftonePaper: '#fbfaf5', contrast: 12 },
  'cmyk-print': { mode: 'halftone', halftoneShape: 'circle', halftoneCell: 6, halftoneColorMode: 'cmyk', saturation: 8 },
  'gameboy': { mode: 'indexed', algorithm: 'bayer4', pixelSize: 4, palettePreset: 'gameboy', palette: PALETTES.gameboy.slice(), paletteSize: 4, contrast: 6 },
  'commodore': { mode: 'indexed', algorithm: 'floyd-steinberg', pixelSize: 3, palettePreset: 'c64', palette: PALETTES.c64.slice(), paletteSize: 16 },
  'pico8': { mode: 'indexed', algorithm: 'floyd-steinberg', pixelSize: 4, palettePreset: 'pico8', palette: PALETTES.pico8.slice(), paletteSize: 16 },
  'risograph': { mode: 'indexed', algorithm: 'floyd-steinberg', pixelSize: 2, palettePreset: 'risograph', palette: PALETTES.risograph.slice(), paletteSize: 6, saturation: 12 },
  'duotone-purple': { mode: 'tonal', algorithm: 'bayer8', pixelSize: 3, tonalLevels: 3, tonalColors: ['#190b2e', '#9b3cc4', '#ffd9ec', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'] },
  'blueprint': { mode: 'tonal', algorithm: 'floyd-steinberg', pixelSize: 2, tonalLevels: 2, tonalColors: ['#0a2a5e', '#cfe3ff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'], invert: false },
  'amber-crt': { mode: 'mono', algorithm: 'bayer8', pixelSize: 3, inkColor: '#ffb000', paperColor: '#0a0700', invert: false },
  'pastel-pop': { mode: 'indexed', algorithm: 'bayer8', pixelSize: 3, palettePreset: 'pastel', palette: PALETTES.pastel.slice(), paletteSize: 6, saturation: 18 },
  'rgb-crunch': { mode: 'rgb', algorithm: 'floyd-steinberg', pixelSize: 2, rgbBits: 1 },
};
const PRESET_LABELS = {
  'classic-mono': 'Classic Mono', 'gothic-atkinson': 'Gothic (Atkinson)', 'newsprint': 'Newsprint Halftone',
  'cmyk-print': 'CMYK Print', 'gameboy': 'Game Boy', 'commodore': 'Commodore 64', 'pico8': 'PICO-8',
  'risograph': 'Risograph', 'duotone-purple': 'Duotone Purple', 'blueprint': 'Blueprint',
  'amber-crt': 'Amber CRT', 'pastel-pop': 'Pastel Pop', 'rgb-crunch': 'RGB Crunch',
};

const PRESET_KEYS = [
  'mode', 'algorithm', 'serpentine', 'pixelSize', 'resample', 'invert',
  'brightness', 'contrast', 'saturation', 'blur', 'sharpen', 'noise', 'denoise',
  'inkColor', 'paperColor', 'threshold',
  'tonalLevels', 'tonalColors',
  'palettePreset', 'paletteSize', 'palette',
  'rgbBits',
  'halftoneShape', 'halftoneCell', 'halftoneAngle', 'halftoneColorMode', 'halftoneInk', 'halftonePaper',
  'exportFormat', 'exportScale',
];

/* ----------------------------------------------------------------------
   4. Runtime state
---------------------------------------------------------------------- */
let S = JSON.parse(JSON.stringify(DEFAULTS));
let currentImage = null; // { bitmap|canvas, width, height, name }
let batch = []; // [{ bitmap, width, height, name, file, status, outBlob, outUrl }]
let showOriginal = false;
let actualSize = false;
let lastOutCanvas = null;

const MAXGRID = 1800;   // cap on dithering-grid long edge (same for preview + export → WYSIWYG)
const PREVIEW_MAX = 1100; // cap on preview canvas long edge (memory)

/* ----------------------------------------------------------------------
   5. Pre-processing (runs on the small grid)
---------------------------------------------------------------------- */
function buildFilter(s) {
  const b = 1 + s.brightness / 100;
  const c = 1 + s.contrast / 100;
  const sat = 1 + s.saturation / 100;
  return `brightness(${b}) contrast(${c}) saturate(${sat}) blur(${s.blur}px)`;
}
function boxBlur(data, w, h) {
  const out = new Float32Array(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, bl = 0, a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const i = (yy * w + xx) * 4;
          r += data[i]; g += data[i + 1]; bl += data[i + 2]; a += data[i + 3]; n++;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = bl / n; out[o + 3] = a / n;
    }
  }
  return out;
}
function preprocessPixels(id, s) {
  const { data, width: w, height: h } = id;
  if (s.denoise > 0) {
    const b = boxBlur(data, w, h), a = clamp(s.denoise / 100, 0, 1);
    for (let i = 0; i < data.length; i++) { if (i % 4 === 3) continue; data[i] = data[i] + (b[i] - data[i]) * a; }
  }
  if (s.sharpen > 0) {
    const b = boxBlur(data, w, h), a = (s.sharpen / 100) * 1.6;
    for (let i = 0; i < data.length; i++) { if (i % 4 === 3) continue; data[i] = clamp255(data[i] + (data[i] - b[i]) * a); }
  }
  if (s.noise > 0) {
    const amt = (s.noise / 100) * 72;
    for (let i = 0; i < data.length; i += 4) {
      const n = (Math.random() - 0.5) * 2 * amt;
      data[i] = clamp255(data[i] + n); data[i + 1] = clamp255(data[i + 1] + n); data[i + 2] = clamp255(data[i + 2] + n);
    }
  }
  if (s.invert) {
    for (let i = 0; i < data.length; i += 4) { data[i] = 255 - data[i]; data[i + 1] = 255 - data[i + 1]; data[i + 2] = 255 - data[i + 2]; }
  }
}

/* ----------------------------------------------------------------------
   6. Dithering cores
---------------------------------------------------------------------- */
function errorDiffuseGray(gray, w, h, kern, levels, serp) {
  const out = new Uint8Array(w * h);
  const step = 255 / (levels - 1);
  const pts = kern.pts, div = kern.div;
  for (let y = 0; y < h; y++) {
    const ltr = !serp || y % 2 === 0;
    const x0 = ltr ? 0 : w - 1, x1 = ltr ? w : -1, dx = ltr ? 1 : -1;
    for (let x = x0; x !== x1; x += dx) {
      const i = y * w + x;
      const old = gray[i];
      const idx = clampIdx(Math.round(old / step), levels);
      out[i] = idx;
      const err = old - idx * step;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const sx = x + (ltr ? p[0] : -p[0]), sy = y + p[1];
        if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
        gray[sy * w + sx] += (err * p[2]) / div;
      }
    }
  }
  return out;
}
function orderedGray(gray, w, h, matrix, m, levels) {
  const out = new Uint8Array(w * h);
  const step = 255 / (levels - 1);
  const area = m * m;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = (matrix[(y % m) * m + (x % m)] + 0.5) / area - 0.5;
      out[y * w + x] = clampIdx(Math.round((gray[y * w + x] + t * step) / step), levels);
    }
  }
  return out;
}
function thresholdGray(gray, w, h, levels) {
  const out = new Uint8Array(w * h), step = 255 / (levels - 1);
  for (let i = 0; i < gray.length; i++) out[i] = clampIdx(Math.round(gray[i] / step), levels);
  return out;
}
function randomGray(gray, w, h, levels) {
  const out = new Uint8Array(w * h), step = 255 / (levels - 1);
  for (let i = 0; i < gray.length; i++) out[i] = clampIdx(Math.round((gray[i] + (Math.random() - 0.5) * step) / step), levels);
  return out;
}

function makePaletteQuant(pal) {
  const cache = new Map();
  return (r, g, b) => {
    const ri = clamp255(r) | 0, gi = clamp255(g) | 0, bi = clamp255(b) | 0;
    const key = (ri << 16) | (gi << 8) | bi;
    const hit = cache.get(key);
    if (hit) return hit;
    let best = pal[0], bd = Infinity;
    for (let k = 0; k < pal.length; k++) {
      const c = pal[k], dr = ri - c[0], dg = gi - c[1], db = bi - c[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bd) { bd = d; best = c; }
    }
    cache.set(key, best);
    return best;
  };
}
function posterize(c, levels) {
  return Math.round((clamp255(c) / 255) * (levels - 1)) / (levels - 1) * 255;
}

function errorDiffuseRGB(buf, w, h, kern, quant, serp, out) {
  const pts = kern.pts, div = kern.div;
  for (let y = 0; y < h; y++) {
    const ltr = !serp || y % 2 === 0;
    const x0 = ltr ? 0 : w - 1, x1 = ltr ? w : -1, dx = ltr ? 1 : -1;
    for (let x = x0; x !== x1; x += dx) {
      const p = (y * w + x) * 3;
      const r = buf[p], g = buf[p + 1], b = buf[p + 2];
      const c = quant(r, g, b);
      const o = (y * w + x) * 4;
      out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
      const er = r - c[0], eg = g - c[1], eb = b - c[2];
      for (let k = 0; k < pts.length; k++) {
        const pt = pts[k];
        const sx = x + (ltr ? pt[0] : -pt[0]), sy = y + pt[1];
        if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
        const q = (sy * w + sx) * 3, wt = pt[2] / div;
        buf[q] += er * wt; buf[q + 1] += eg * wt; buf[q + 2] += eb * wt;
      }
    }
  }
}
function staticRGB(data, w, h, algo, quant, spread) {
  const m = algo.m, matrix = algo.matrix, area = m ? m * m : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let bias = 0;
      if (algo.type === 'ordered') bias = ((matrix[(y % m) * m + (x % m)] + 0.5) / area - 0.5) * spread;
      else if (algo.type === 'random') bias = (Math.random() - 0.5) * spread;
      const i = (y * w + x) * 4;
      const c = quant(data[i] + bias, data[i + 1] + bias, data[i + 2] + bias);
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
  }
}

function tonalRamp(s, levels) {
  const out = [];
  for (let i = 0; i < levels; i++) out.push(hexToRgb(s.tonalColors[i] || s.tonalColors[s.tonalColors.length - 1]));
  return out;
}

function applyMode(id, s) {
  const { data, width: w, height: h } = id;
  const algo = ALGO_BY_ID[s.algorithm] || ALGO_BY_ID['floyd-steinberg'];

  if (s.mode === 'mono' || s.mode === 'tonal') {
    const levels = s.mode === 'mono' ? 2 : clamp(s.tonalLevels, 2, 8);
    const gray = new Float32Array(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      let g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (s.mode === 'mono') g += s.threshold;
      gray[p] = g;
    }
    let idx;
    if (algo.type === 'ed') idx = errorDiffuseGray(gray, w, h, algo.kernel, levels, s.serpentine);
    else if (algo.type === 'ordered') idx = orderedGray(gray, w, h, algo.matrix, algo.m, levels);
    else if (algo.type === 'random') idx = randomGray(gray, w, h, levels);
    else idx = thresholdGray(gray, w, h, levels);
    const colors = s.mode === 'mono' ? [hexToRgb(s.inkColor), hexToRgb(s.paperColor)] : tonalRamp(s, levels);
    for (let p = 0, i = 0; p < idx.length; p++, i += 4) {
      const c = colors[idx[p]] || colors[colors.length - 1];
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
    return;
  }

  if (s.mode === 'indexed') {
    const pal = (s.palette.length ? s.palette : ['#000000', '#ffffff']).map(hexToRgb);
    const quant = makePaletteQuant(pal);
    if (algo.type === 'ed') {
      const buf = new Float32Array(w * h * 3);
      for (let i = 0, p = 0; i < data.length; i += 4, p += 3) { buf[p] = data[i]; buf[p + 1] = data[i + 1]; buf[p + 2] = data[i + 2]; }
      errorDiffuseRGB(buf, w, h, algo.kernel, quant, s.serpentine, data);
    } else {
      staticRGB(data, w, h, algo, quant, 64);
    }
    return;
  }

  if (s.mode === 'rgb') {
    const levels = Math.pow(2, clamp(s.rgbBits, 1, 8));
    const quant = (r, g, b) => [posterize(r, levels), posterize(g, levels), posterize(b, levels)];
    const spread = 255 / (levels - 1);
    if (algo.type === 'ed') {
      const buf = new Float32Array(w * h * 3);
      for (let i = 0, p = 0; i < data.length; i += 4, p += 3) { buf[p] = data[i]; buf[p + 1] = data[i + 1]; buf[p + 2] = data[i + 2]; }
      errorDiffuseRGB(buf, w, h, algo.kernel, quant, s.serpentine, data);
    } else {
      staticRGB(data, w, h, algo, quant, spread);
    }
  }
}

/* ----------------------------------------------------------------------
   7. Median-cut palette extraction
---------------------------------------------------------------------- */
function medianCut(pixels, count) {
  // pixels: array of [r,g,b]
  let boxes = [pixels];
  while (boxes.length < count) {
    // pick box with largest channel range
    let bi = -1, bRange = -1, bChan = 0;
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i];
      if (bx.length < 2) continue;
      let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0;
      for (const p of bx) {
        if (p[0] < rmin) rmin = p[0]; if (p[0] > rmax) rmax = p[0];
        if (p[1] < gmin) gmin = p[1]; if (p[1] > gmax) gmax = p[1];
        if (p[2] < bmin) bmin = p[2]; if (p[2] > bmax) bmax = p[2];
      }
      const rr = rmax - rmin, gr = gmax - gmin, br = bmax - bmin;
      const r = Math.max(rr, gr, br);
      if (r > bRange) { bRange = r; bi = i; bChan = rr >= gr && rr >= br ? 0 : gr >= br ? 1 : 2; }
    }
    if (bi < 0) break;
    const box = boxes[bi];
    box.sort((a, b) => a[bChan] - b[bChan]);
    const mid = box.length >> 1;
    boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.filter((b) => b.length).map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const p of b) { r += p[0]; g += p[1]; bl += p[2]; }
    return rgbToHex(r / b.length, g / b.length, bl / b.length);
  });
}
function extractPalette(img, count) {
  const c = document.createElement('canvas');
  const scale = Math.min(1, 128 / Math.max(img.width, img.height));
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img.bitmap || img.canvas, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; px.push([d[i], d[i + 1], d[i + 2]]); }
  if (!px.length) return ['#000000', '#ffffff'];
  return medianCut(px, clamp(count, 2, 64));
}

/* ----------------------------------------------------------------------
   8. Halftone renderer
---------------------------------------------------------------------- */
function rgb2cmyk(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 0.999) return [0, 0, 0, 1];
  return [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k];
}
function makeSampler(img, s, outW, outH, cell) {
  const sw = clamp(Math.round((outW / Math.max(2, cell)) * 3), 16, 1400);
  const sh = Math.max(2, Math.round((sw * outH) / outW));
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.filter = buildFilter(s);
  ctx.drawImage(img.bitmap || img.canvas, 0, 0, sw, sh);
  ctx.filter = 'none';
  const d = ctx.getImageData(0, 0, sw, sh).data;
  if (s.invert) for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
  return { d, sw, sh, outW, outH };
}
function sampleAt(sm, x, y) {
  const sx = clamp(Math.floor((x / sm.outW) * sm.sw), 0, sm.sw - 1);
  const sy = clamp(Math.floor((y / sm.outH) * sm.sh), 0, sm.sh - 1);
  const i = (sy * sm.sw + sx) * 4;
  return [sm.d[i], sm.d[i + 1], sm.d[i + 2]];
}
function drawShape(ctx, shape, x, y, cell, d, a) {
  if (d <= 0.003) return;
  const r = (cell / 2) * Math.sqrt(d);
  switch (shape) {
    case 'square': {
      const sq = cell * Math.sqrt(d);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillRect(-sq / 2, -sq / 2, sq, sq); ctx.restore(); break;
    }
    case 'diamond': {
      const sq = cell * Math.sqrt(d);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 4); ctx.fillRect(-sq / 2, -sq / 2, sq, sq); ctx.restore(); break;
    }
    case 'ellipse': {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.55, 0, 0, 7); ctx.fill(); ctx.restore(); break;
    }
    case 'line': {
      const th = cell * d;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillRect(-cell * 0.75, -th / 2, cell * 1.5, th); ctx.restore(); break;
    }
    case 'cross': {
      const th = cell * d * 0.5, ln = cell * Math.sqrt(d);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.fillRect(-ln / 2, -th / 2, ln, th); ctx.fillRect(-th / 2, -ln / 2, th, ln); ctx.restore(); break;
    }
    default:
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
}
function halftonePass(ctx, sm, s, outW, outH, cell, angleDeg, color, channelFn) {
  ctx.fillStyle = color;
  const a = (angleDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const diag = Math.hypot(outW, outH), cx = outW / 2, cy = outH / 2;
  for (let v = -diag; v <= diag; v += cell) {
    for (let u = -diag; u <= diag; u += cell) {
      const x = cx + u * cos - v * sin, y = cy + u * sin + v * cos;
      if (x < -cell || x > outW + cell || y < -cell || y > outH + cell) continue;
      const d = channelFn(sampleAt(sm, x, y));
      drawShape(ctx, s.halftoneShape, x, y, cell, d, a);
    }
  }
}
function buildHalftone(img, s, outW, outH) {
  const out = document.createElement('canvas'); out.width = outW; out.height = outH;
  const ctx = out.getContext('2d');
  const rel = outW / img.width;
  const cell = Math.max(2, s.halftoneCell * rel);
  const sm = makeSampler(img, s, outW, outH, cell);

  if (s.halftoneColorMode === 'cmyk') {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH);
    ctx.globalCompositeOperation = 'multiply';
    const planes = [
      { col: '#00aeef', ang: 15, ch: 0 },
      { col: '#ec008c', ang: 75, ch: 1 },
      { col: '#fff200', ang: 0, ch: 2 },
      { col: '#000000', ang: 45, ch: 3 },
    ];
    for (const pl of planes) {
      halftonePass(ctx, sm, s, outW, outH, cell, pl.ang, pl.col, (rgb) => rgb2cmyk(rgb[0], rgb[1], rgb[2])[pl.ch]);
    }
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = s.halftonePaper; ctx.fillRect(0, 0, outW, outH);
    halftonePass(ctx, sm, s, outW, outH, cell, s.halftoneAngle, s.halftoneInk,
      (rgb) => 1 - (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255);
  }
  return out;
}

/* ----------------------------------------------------------------------
   9. Pipeline: source + settings -> output canvas
---------------------------------------------------------------------- */
function buildOutput(img, s, opts) {
  const preview = !!(opts && opts.preview);
  const natW = img.width, natH = img.height;

  // output dimensions
  let outW, outH;
  if (preview) {
    const sc = Math.min(1, PREVIEW_MAX / Math.max(natW, natH));
    outW = Math.max(1, Math.round(natW * sc)); outH = Math.max(1, Math.round(natH * sc));
  } else {
    const sc = s.exportScale || 1;
    outW = Math.max(1, Math.round(natW * sc)); outH = Math.max(1, Math.round(natH * sc));
  }

  if (s.mode === 'halftone') return buildHalftone(img, s, outW, outH);

  // grid resolution (anchored to source so preview == export)
  let gw = Math.max(1, Math.round(natW / s.pixelSize));
  let gh = Math.max(1, Math.round(natH / s.pixelSize));
  if (Math.max(gw, gh) > MAXGRID) {
    const k = MAXGRID / Math.max(gw, gh);
    gw = Math.max(1, Math.round(gw * k)); gh = Math.max(1, Math.round(gh * k));
  }

  const gc = document.createElement('canvas'); gc.width = gw; gc.height = gh;
  const gctx = gc.getContext('2d', { willReadFrequently: true });
  gctx.imageSmoothingEnabled = s.resample !== 'pixel';
  gctx.imageSmoothingQuality = 'high';
  gctx.filter = buildFilter(s);
  gctx.drawImage(img.bitmap || img.canvas, 0, 0, gw, gh);
  gctx.filter = 'none';

  const id = gctx.getImageData(0, 0, gw, gh);
  preprocessPixels(id, s);
  applyMode(id, s);
  gctx.putImageData(id, 0, 0);

  const out = document.createElement('canvas'); out.width = outW; out.height = outH;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = false;
  octx.drawImage(gc, 0, 0, gw, gh, 0, 0, outW, outH);
  return out;
}

/* ----------------------------------------------------------------------
   10. Preview rendering (debounced)
---------------------------------------------------------------------- */
let renderTimer = null;
function scheduleRender() {
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(renderPreview, 70);
}
function renderPreview() {
  const canvas = $('previewCanvas');
  if (!currentImage) { $('dropZone').classList.remove('hidden'); canvas.classList.add('hidden'); return; }
  $('dropZone').classList.add('hidden'); canvas.classList.remove('hidden');
  $('procBadge').classList.add('show');
  requestAnimationFrame(() => {
    try {
      let out;
      if (showOriginal) {
        out = document.createElement('canvas');
        const sc = Math.min(1, PREVIEW_MAX / Math.max(currentImage.width, currentImage.height));
        out.width = Math.round(currentImage.width * sc); out.height = Math.round(currentImage.height * sc);
        out.getContext('2d').drawImage(currentImage.bitmap || currentImage.canvas, 0, 0, out.width, out.height);
      } else {
        out = buildOutput(currentImage, S, { preview: true });
        lastOutCanvas = out;
      }
      canvas.width = out.width; canvas.height = out.height;
      canvas.getContext('2d').drawImage(out, 0, 0);
      let gw = Math.max(1, Math.round(currentImage.width / S.pixelSize));
      let gh = Math.max(1, Math.round(currentImage.height / S.pixelSize));
      if (Math.max(gw, gh) > MAXGRID) { const k = MAXGRID / Math.max(gw, gh); gw = Math.round(gw * k); gh = Math.round(gh * k); }
      const gridTxt = S.mode === 'halftone' ? '' : ` · grid ${gw}×${gh}`;
      $('dimsLabel').textContent = `${currentImage.width}×${currentImage.height}px${gridTxt}`;
    } catch (e) {
      console.error(e); toast('Render error: ' + e.message, 'err');
    }
    $('procBadge').classList.remove('show');
  });
}

/* ----------------------------------------------------------------------
   11. Image loading
---------------------------------------------------------------------- */
async function loadImageFile(file) {
  try {
    const bmp = await createImageBitmap(file);
    return { bitmap: bmp, width: bmp.width, height: bmp.height, name: file.name };
  } catch (e) {
    return await new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { res({ bitmap: im, width: im.naturalWidth, height: im.naturalHeight, name: file.name }); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not load image')); };
      im.src = url;
    });
  }
}
async function setSingleImage(file) {
  try {
    currentImage = await loadImageFile(file);
    showOriginal = false;
    $('btnCompare').classList.remove('active');
    renderPreview();
    toast('Loaded ' + file.name);
  } catch (e) { toast('Failed to load image', 'err'); }
}
function generateSample() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 440;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 640, 440);
  g.addColorStop(0, '#1b2a6b'); g.addColorStop(0.5, '#b5179e'); g.addColorStop(1, '#f7b801');
  x.fillStyle = g; x.fillRect(0, 0, 640, 440);
  const rg = x.createRadialGradient(470, 140, 10, 470, 140, 220);
  rg.addColorStop(0, 'rgba(255,255,255,.95)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = rg; x.fillRect(0, 0, 640, 440);
  x.fillStyle = 'rgba(0,0,0,.35)';
  for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(120 + i * 60, 330 + (i % 2) * 30, 46 - i * 5, 0, 7); x.fill(); }
  x.fillStyle = '#fff'; x.font = 'bold 120px Georgia, serif'; x.textBaseline = 'middle';
  x.fillText('d', 60, 150); x.fillStyle = 'rgba(0,0,0,.5)'; x.fillText('d', 64, 154);
  x.fillStyle = '#0d0d12'; x.font = 'bold 26px system-ui, sans-serif';
  x.fillText('dotter sample', 60, 410);
  currentImage = { canvas: c, width: 640, height: 440, name: 'sample.png' };
  showOriginal = false;
  renderPreview();
}

/* ----------------------------------------------------------------------
   12. UI binding
---------------------------------------------------------------------- */
const SLIDERS = [
  { id: 'pixelSize', fmt: (v) => v + ' px' },
  { id: 'threshold', fmt: (v) => (v > 0 ? '+' : '') + v },
  { id: 'tonalLevels', fmt: (v) => v + ' tones', after: renderTonalColors },
  { id: 'paletteSize', fmt: (v) => v + ' colors' },
  { id: 'rgbBits', fmt: (v) => Math.pow(2, v) + '/ch (' + Math.pow(Math.pow(2, v), 3) + ')' },
  { id: 'halftoneCell', fmt: (v) => v + ' px' },
  { id: 'halftoneAngle', fmt: (v) => v + '°' },
  { id: 'brightness', fmt: (v) => (v > 0 ? '+' : '') + v },
  { id: 'contrast', fmt: (v) => (v > 0 ? '+' : '') + v },
  { id: 'saturation', fmt: (v) => (v > 0 ? '+' : '') + v },
  { id: 'blur', fmt: (v) => v.toFixed(1) },
  { id: 'sharpen', fmt: (v) => v + '%' },
  { id: 'noise', fmt: (v) => v + '%' },
  { id: 'denoise', fmt: (v) => v + '%' },
  { id: 'exportScale', fmt: (v) => v + '×' },
];
const SELECTS = [
  { id: 'algorithm' }, { id: 'resample' }, { id: 'halftoneShape' },
  { id: 'halftoneColorMode', after: updateModeVisibility }, { id: 'exportFormat' },
  { id: 'palettePreset', after: onPalettePreset },
];
const COLORS = ['inkColor', 'paperColor', 'halftoneInk', 'halftonePaper'];
const CHECKS = ['serpentine', 'invert'];

function bindControls() {
  SLIDERS.forEach((sl) => {
    const el = $(sl.id); if (!el) return;
    el.addEventListener('input', () => {
      S[sl.id] = parseFloat(el.value);
      const v = $(sl.id + 'Val'); if (v) v.textContent = sl.fmt(S[sl.id]);
      if (sl.after) sl.after();
      scheduleRender();
    });
  });
  SELECTS.forEach((se) => {
    const el = $(se.id); if (!el) return;
    el.addEventListener('change', () => { S[se.id] = el.value; if (se.after) se.after(); scheduleRender(); });
  });
  COLORS.forEach((id) => {
    const el = $(id); if (!el) return;
    el.addEventListener('input', () => { S[id] = el.value; scheduleRender(); });
  });
  CHECKS.forEach((id) => {
    const el = $(id); if (!el) return;
    el.addEventListener('change', () => { S[id] = el.checked; scheduleRender(); });
  });
  // mode segmented control
  document.querySelectorAll('#modeSeg .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      S.mode = btn.dataset.mode;
      document.querySelectorAll('#modeSeg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      updateModeVisibility();
      scheduleRender();
    });
  });
}

function updateModeVisibility() {
  document.querySelectorAll('[data-modes]').forEach((el) => {
    const modes = el.dataset.modes.split(',');
    el.style.display = modes.includes(S.mode) ? '' : 'none';
  });
  // halftone ink/paper only for mono halftone
  const htColors = $('halftoneColorsRow');
  if (htColors) htColors.style.display = (S.mode === 'halftone' && S.halftoneColorMode === 'mono') ? '' : 'none';
}

function refreshUIFromState() {
  SLIDERS.forEach((sl) => {
    const el = $(sl.id); if (!el) return;
    el.value = S[sl.id];
    const v = $(sl.id + 'Val'); if (v) v.textContent = sl.fmt(S[sl.id]);
  });
  SELECTS.forEach((se) => { const el = $(se.id); if (el) el.value = S[se.id]; });
  COLORS.forEach((id) => { const el = $(id); if (el) el.value = normalizeHex(S[id]); });
  CHECKS.forEach((id) => { const el = $(id); if (el) el.checked = !!S[id]; });
  document.querySelectorAll('#modeSeg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === S.mode));
  renderTonalColors();
  renderPaletteSwatches();
  updateModeVisibility();
}

/* dynamic: tonal colors */
function renderTonalColors() {
  const wrap = $('tonalColors'); if (!wrap) return;
  wrap.innerHTML = '';
  const n = clamp(S.tonalLevels, 2, 8);
  for (let i = 0; i < n; i++) {
    const inp = document.createElement('input');
    inp.type = 'color'; inp.value = normalizeHex(S.tonalColors[i] || '#888888');
    inp.title = i === 0 ? 'Shadows' : i === n - 1 ? 'Highlights' : 'Tone ' + (i + 1);
    inp.addEventListener('input', () => { S.tonalColors[i] = inp.value; scheduleRender(); });
    wrap.appendChild(inp);
  }
}

/* dynamic: palette swatches */
function onPalettePreset() {
  const key = S.palettePreset;
  if (key && PALETTES[key]) {
    S.palette = PALETTES[key].slice();
    S.paletteSize = S.palette.length;
    const sz = $('paletteSize'); if (sz) sz.value = S.paletteSize;
    const szv = $('paletteSizeVal'); if (szv) szv.textContent = S.paletteSize + ' colors';
    renderPaletteSwatches();
  }
}
function renderPaletteSwatches() {
  const wrap = $('paletteSwatches'); if (!wrap) return;
  wrap.innerHTML = '';
  S.palette.forEach((hex, i) => {
    const cell = document.createElement('div'); cell.className = 'swatch';
    const inp = document.createElement('input'); inp.type = 'color'; inp.value = normalizeHex(hex);
    inp.addEventListener('input', () => { S.palette[i] = inp.value; scheduleRender(); });
    const del = document.createElement('button'); del.className = 'swatch-del'; del.textContent = '×'; del.title = 'Remove';
    del.addEventListener('click', () => {
      if (S.palette.length <= 2) { toast('Need at least 2 colors', 'err'); return; }
      S.palette.splice(i, 1); renderPaletteSwatches(); scheduleRender();
    });
    cell.appendChild(inp); cell.appendChild(del); wrap.appendChild(cell);
  });
  const cnt = $('paletteCount'); if (cnt) cnt.textContent = S.palette.length + ' colors';
}

/* ----------------------------------------------------------------------
   13. Presets I/O
---------------------------------------------------------------------- */
function currentPreset() {
  const p = {};
  PRESET_KEYS.forEach((k) => { p[k] = S[k]; });
  p.tonalColors = S.tonalColors.slice();
  p.palette = S.palette.slice();
  return p;
}
function applyPresetObject(obj) {
  S = JSON.parse(JSON.stringify(DEFAULTS));
  PRESET_KEYS.forEach((k) => { if (obj[k] !== undefined) S[k] = obj[k]; });
  if (!Array.isArray(S.tonalColors) || S.tonalColors.length < 8) {
    const base = (S.tonalColors || []).slice();
    while (base.length < 8) base.push(base[base.length - 1] || '#ffffff');
    S.tonalColors = base;
  }
  if (!Array.isArray(S.palette) || S.palette.length < 2) S.palette = PALETTES.bw.slice();
  refreshUIFromState();
  scheduleRender();
}
async function copyPreset() {
  const json = JSON.stringify(currentPreset(), null, 2);
  $('presetJson').value = json;
  let ok = false;
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(json); ok = true; } } catch (e) { /* fall through */ }
  if (!ok) {
    const ta = $('presetJson'); ta.focus(); ta.select();
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  }
  toast(ok ? 'Preset copied to clipboard' : 'Preset shown below — copy manually', ok ? '' : 'err');
}
function downloadPreset() {
  const blob = new Blob([JSON.stringify(currentPreset(), null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'dotter-preset.json');
}
function applyPresetFromText() {
  try { applyPresetObject(JSON.parse($('presetJson').value)); toast('Preset applied'); }
  catch (e) { toast('Invalid preset JSON', 'err'); }
}

/* ----------------------------------------------------------------------
   14. Export (single + batch)
---------------------------------------------------------------------- */
function mimeFor(fmt) { return fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png'; }
function extFor(fmt) { return fmt === 'jpeg' ? 'jpg' : fmt === 'webp' ? 'webp' : 'png'; }
function canvasToBlob(canvas, fmt) {
  return new Promise((res) => {
    const q = fmt === 'png' ? undefined : 0.92;
    canvas.toBlob((b) => res(b), mimeFor(fmt), q);
  });
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportSingle() {
  if (!currentImage) { toast('Load an image first', 'err'); return; }
  $('procBadge').classList.add('show');
  await new Promise((r) => setTimeout(r, 16));
  try {
    const out = buildOutput(currentImage, S, { preview: false });
    const blob = await canvasToBlob(out, S.exportFormat);
    downloadBlob(blob, baseName(currentImage.name) + '_dotter.' + extFor(S.exportFormat));
    toast('Image exported (' + out.width + '×' + out.height + ')');
  } catch (e) { toast('Export failed: ' + e.message, 'err'); }
  $('procBadge').classList.remove('show');
}

/* ----------------------------------------------------------------------
   15. Batch
---------------------------------------------------------------------- */
async function addBatchFiles(files) {
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    try {
      const img = await loadImageFile(f);
      batch.push({ ...img, file: f, status: 'ready', outBlob: null, outUrl: null });
    } catch (e) { /* skip */ }
  }
  renderBatchGrid();
  if (batch.length) toast(batch.length + ' image' + (batch.length > 1 ? 's' : '') + ' in batch');
}
function renderBatchGrid() {
  const grid = $('batchGrid'); grid.innerHTML = '';
  if (!batch.length) { $('batchEmpty').classList.remove('hidden'); } else { $('batchEmpty').classList.add('hidden'); }
  batch.forEach((it, i) => {
    const card = document.createElement('div'); card.className = 'batch-card';
    const thumb = document.createElement('canvas'); thumb.className = 'batch-thumb';
    const tw = 180, th = Math.max(1, Math.round((it.height / it.width) * tw));
    thumb.width = tw; thumb.height = th;
    const tctx = thumb.getContext('2d');
    if (it.outCanvas) { tctx.imageSmoothingEnabled = false; tctx.drawImage(it.outCanvas, 0, 0, tw, th); }
    else tctx.drawImage(it.bitmap || it.canvas, 0, 0, tw, th);
    const meta = document.createElement('div'); meta.className = 'batch-meta';
    meta.innerHTML = `<span class="batch-name" title="${it.name}">${it.name}</span>` +
      `<span class="chip ${it.status}">${it.status}</span>`;
    const actions = document.createElement('div'); actions.className = 'batch-actions';
    const dl = document.createElement('button'); dl.className = 'mini'; dl.textContent = 'Download';
    dl.disabled = !it.outBlob;
    dl.addEventListener('click', () => { if (it.outBlob) downloadBlob(it.outBlob, baseName(it.name) + '_dotter.' + extFor(S.exportFormat)); });
    const rm = document.createElement('button'); rm.className = 'mini ghost'; rm.textContent = 'Remove';
    rm.addEventListener('click', () => { if (it.outUrl) URL.revokeObjectURL(it.outUrl); batch.splice(i, 1); renderBatchGrid(); });
    actions.appendChild(dl); actions.appendChild(rm);
    card.appendChild(thumb); card.appendChild(meta); card.appendChild(actions);
    grid.appendChild(card);
  });
  $('batchCount').textContent = batch.length ? batch.length + ' images' : '';
}
async function processBatch() {
  if (!batch.length) { toast('Add images to the batch first', 'err'); return; }
  const bar = $('batchBarFill'), status = $('batchStatus');
  $('btnProcessAll').disabled = true;
  for (let i = 0; i < batch.length; i++) {
    const it = batch[i];
    it.status = 'processing'; renderBatchGrid();
    status.textContent = `Processing ${i + 1} / ${batch.length}…`;
    await new Promise((r) => setTimeout(r, 8));
    try {
      const out = buildOutput(it, S, { preview: false });
      it.outCanvas = out;
      it.outBlob = await canvasToBlob(out, S.exportFormat);
      if (it.outUrl) URL.revokeObjectURL(it.outUrl);
      it.outUrl = URL.createObjectURL(it.outBlob);
      it.status = 'done';
    } catch (e) { it.status = 'error'; }
    bar.style.width = Math.round(((i + 1) / batch.length) * 100) + '%';
    renderBatchGrid();
  }
  status.textContent = 'Done — ' + batch.filter((b) => b.status === 'done').length + ' processed';
  $('btnProcessAll').disabled = false;
  $('btnDownloadZip').disabled = !batch.some((b) => b.outBlob);
  toast('Batch processed');
}
async function downloadBatchZip() {
  const done = batch.filter((b) => b.outBlob);
  if (!done.length) { toast('Process the batch first', 'err'); return; }
  $('batchStatus').textContent = 'Packaging ZIP…';
  const files = [];
  const used = {};
  for (const it of done) {
    let name = baseName(it.name) + '_dotter.' + extFor(S.exportFormat);
    if (used[name]) { name = baseName(it.name) + '_dotter_' + used[name] + '.' + extFor(S.exportFormat); used[baseName(it.name) + '_dotter.' + extFor(S.exportFormat)]++; }
    else used[name] = 1;
    const buf = new Uint8Array(await it.outBlob.arrayBuffer());
    files.push({ name, data: buf });
  }
  // include the preset for reproducibility
  files.push({ name: 'dotter-preset.json', data: new TextEncoder().encode(JSON.stringify(currentPreset(), null, 2)) });
  const zip = makeZip(files);
  downloadBlob(zip, 'dotter-batch.zip');
  $('batchStatus').textContent = 'ZIP downloaded (' + done.length + ' images)';
}

/* minimal STORE-method ZIP writer */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
  for (const f of files) {
    const nb = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new Uint8Array(30 + nb.length); const dv = new DataView(lh.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0, true); dv.setUint16(8, 0, true);
    dv.setUint16(10, 0, true); dv.setUint16(12, 0, true); dv.setUint32(14, crc, true); dv.setUint32(18, size, true);
    dv.setUint32(22, size, true); dv.setUint16(26, nb.length, true); dv.setUint16(28, 0, true); lh.set(nb, 30);
    chunks.push(lh, f.data);
    const ch = new Uint8Array(46 + nb.length); const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, nb.length, true);
    cv.setUint32(42, offset, true); ch.set(nb, 46);
    central.push(ch); offset += lh.length + size;
  }
  let cdSize = 0; for (const c of central) cdSize += c.length;
  const cdOffset = offset;
  const eo = new Uint8Array(22); const ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, cdOffset, true);
  return new Blob([...chunks, ...central, eo], { type: 'application/zip' });
}

/* ----------------------------------------------------------------------
   16. Tabs + drag/drop wiring
---------------------------------------------------------------------- */
function switchTab(which) {
  const single = which === 'single';
  $('tabSingle').classList.toggle('active', single);
  $('tabBatch').classList.toggle('active', !single);
  $('singleView').classList.toggle('hidden', !single);
  $('batchView').classList.toggle('hidden', single);
}
function wireDrop(el, handler) {
  ['dragenter', 'dragover'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('drag'); }));
  el.addEventListener('drop', (e) => { handler(e.dataTransfer.files); });
}

/* ----------------------------------------------------------------------
   17. Init
---------------------------------------------------------------------- */
function buildAlgorithmOptions() {
  const sel = $('algorithm'); sel.innerHTML = '';
  const groups = {};
  ALGORITHMS.forEach((a) => { (groups[a.group] = groups[a.group] || []).push(a); });
  Object.keys(groups).forEach((g) => {
    const og = document.createElement('optgroup'); og.label = `${g} (${groups[g].length})`;
    groups[g].forEach((a) => { const o = document.createElement('option'); o.value = a.id; o.textContent = a.label; og.appendChild(o); });
    sel.appendChild(og);
  });
}
function buildPaletteOptions() {
  const sel = $('palettePreset'); sel.innerHTML = '';
  Object.keys(PALETTES).forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = `${PALETTE_LABELS[k]} (${PALETTES[k].length})`; sel.appendChild(o); });
}
function buildPresetOptions() {
  const sel = $('presetBuiltin'); sel.innerHTML = '<option value="">Load a preset…</option>';
  Object.keys(PRESETS).forEach((k) => { const o = document.createElement('option'); o.value = k; o.textContent = PRESET_LABELS[k]; sel.appendChild(o); });
}

function init() {
  buildAlgorithmOptions();
  buildPaletteOptions();
  buildPresetOptions();
  bindControls();
  refreshUIFromState();

  // top bar
  $('btnUpload').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', (e) => { if (e.target.files[0]) setSingleImage(e.target.files[0]); e.target.value = ''; });
  $('btnExport').addEventListener('click', exportSingle);
  $('btnExportSide').addEventListener('click', exportSingle);
  $('btnReset').addEventListener('click', () => { applyPresetObject(JSON.parse(JSON.stringify(DEFAULTS))); toast('Settings reset'); });
  $('tabSingle').addEventListener('click', () => switchTab('single'));
  $('tabBatch').addEventListener('click', () => switchTab('batch'));

  // stage
  $('btnSample').addEventListener('click', generateSample);
  $('btnCompare').addEventListener('click', () => { showOriginal = !showOriginal; $('btnCompare').classList.toggle('active', showOriginal); renderPreview(); });
  $('btnZoom').addEventListener('click', () => { actualSize = !actualSize; $('previewCanvas').classList.toggle('actual', actualSize); $('btnZoom').classList.toggle('active', actualSize); });
  $('dropPick').addEventListener('click', () => $('fileInput').click());
  wireDrop($('stage'), (files) => { if (files[0]) setSingleImage(files[0]); });

  // palette tools
  $('btnExtractPalette').addEventListener('click', () => {
    if (!currentImage) { toast('Load an image first', 'err'); return; }
    S.palette = extractPalette(currentImage, S.paletteSize);
    renderPaletteSwatches(); scheduleRender();
    toast('Extracted ' + S.palette.length + ' colors');
  });
  $('btnAddSwatch').addEventListener('click', () => { S.palette.push('#888888'); renderPaletteSwatches(); scheduleRender(); });

  // presets
  $('presetBuiltin').addEventListener('change', (e) => {
    const k = e.target.value; if (!k) return;
    applyPresetObject({ ...DEFAULTS, ...PRESETS[k] });
    toast('Applied: ' + PRESET_LABELS[k]);
    e.target.value = '';
  });
  $('btnCopyPreset').addEventListener('click', copyPreset);
  $('btnDownloadPreset').addEventListener('click', downloadPreset);
  $('btnImportPreset').addEventListener('click', () => $('presetFileInput').click());
  $('presetFileInput').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { try { applyPresetObject(JSON.parse(r.result)); toast('Preset imported'); } catch (err) { toast('Invalid preset file', 'err'); } };
    r.readAsText(f); e.target.value = '';
  });
  $('btnApplyJson').addEventListener('click', applyPresetFromText);

  // batch
  $('btnBatchAdd').addEventListener('click', () => $('batchFileInput').click());
  $('batchFileInput').addEventListener('change', (e) => { addBatchFiles([...e.target.files]); e.target.value = ''; });
  wireDrop($('batchDrop'), (files) => addBatchFiles([...files]));
  $('btnProcessAll').addEventListener('click', processBatch);
  $('btnDownloadZip').addEventListener('click', downloadBatchZip);
  $('btnClearBatch').addEventListener('click', () => { batch.forEach((b) => b.outUrl && URL.revokeObjectURL(b.outUrl)); batch = []; renderBatchGrid(); $('batchBarFill').style.width = '0%'; $('batchStatus').textContent = ''; });

  // prevent the window from navigating when files are dropped outside zones
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  renderBatchGrid();
  generateSample();
}

document.addEventListener('DOMContentLoaded', init);
