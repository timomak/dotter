// Dev-only self test: loads app.js into a VM with DOM stubs and exercises the
// pure (DOM-free) functions to verify the dithering/zip/palette math.
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const ctx = {
  document: { addEventListener() {}, createElement() { return { getContext() { return {}; } }; }, querySelectorAll() { return []; }, querySelector() { return null; }, getElementById() { return null; } },
  navigator: {}, window: {},
  Blob, TextEncoder, TextDecoder, console,
  setTimeout, clearTimeout, requestAnimationFrame: (f) => f(),
  Math, JSON, Uint8Array, Uint32Array, Uint8ClampedArray, Float32Array, DataView, Map, Array, parseInt, parseFloat, isNaN,
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; } else { fail++; console.log('  FAIL:', name); } };

// 1. CRC32 of "123456789" must be 0xCBF43926
ok('crc32 vector', ctx.crc32(new TextEncoder().encode('123456789')) === 0xCBF43926);

// 2. Bayer 2x2 must contain 0,1,2,3
const b2 = ctx.flat(ctx.bayer(2));
ok('bayer2 values', [...b2].sort().join() === '0,1,2,3');
ok('bayer4 size', ctx.bayer(4).length === 4);

// kernels (const ED isn't exposed on the VM global, so define what we need)
const FS = { div: 16, pts: [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]] };
const ATK = { div: 8, pts: [[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]] };
const STUCKI = { div: 42, pts: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2], [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]] };
const BAYER8 = ctx.flat(ctx.bayer(8));

// 3. errorDiffuseGray on a flat mid-gray -> mix of 0 and 1, average near 0.5
const W = 64, H = 64;
const gray = new Float32Array(W * H).fill(128);
const idx = ctx.errorDiffuseGray(gray, W, H, FS, 2, true);
let only01 = true, sum = 0;
for (const v of idx) { if (v !== 0 && v !== 1) only01 = false; sum += v; }
ok('FS output binary', only01);
ok('FS ~50% density', Math.abs(sum / idx.length - 0.5) < 0.06);

// 4. errorDiffuseGray on black stays 0, on white stays 1
const black = new Float32Array(16).fill(0);
ok('black -> all ink', [...ctx.errorDiffuseGray(black, 4, 4, ATK, 2, false)].every((v) => v === 0));
const white = new Float32Array(16).fill(255);
ok('white -> all paper', [...ctx.errorDiffuseGray(white, 4, 4, ATK, 2, false)].every((v) => v === 1));

// 5. ordered dither produces binary output too
const og = ctx.orderedGray(new Float32Array(64 * 64).fill(120), 64, 64, BAYER8, 8, 2);
ok('ordered binary', [...og].every((v) => v === 0 || v === 1));

// 6. tonal: 3 levels -> indices in 0..2
const t = ctx.errorDiffuseGray(new Float32Array(64 * 64).fill(128), 64, 64, STUCKI, 3, true);
ok('3-level range', [...t].every((v) => v >= 0 && v <= 2));

// 7. palette quant picks nearest
const q = ctx.makePaletteQuant([[0, 0, 0], [255, 255, 255]]);
ok('quant near black', q(20, 10, 5).join() === '0,0,0');
ok('quant near white', q(240, 250, 200).join() === '255,255,255');

// 8. posterize
ok('posterize 2-level', ctx.posterize(200, 2) === 255 && ctx.posterize(40, 2) === 0);

// 9. median cut returns requested-ish count of valid hex
const px = [];
for (let i = 0; i < 400; i++) px.push([(i * 7) % 256, (i * 13) % 256, (i * 29) % 256]);
const pal = ctx.medianCut(px, 8);
ok('median cut count', pal.length === 8);
ok('median cut hex', pal.every((h) => /^#[0-9a-f]{6}$/.test(h)));

// 10. ZIP: build a 2-file zip and verify structure (PK signature + EOCD)
const zip = ctx.makeZip([
  { name: 'a.txt', data: new TextEncoder().encode('hello dotter') },
  { name: 'b.txt', data: new TextEncoder().encode('second file') },
]);
const buf = Buffer.from(await zip.arrayBuffer());
ok('zip local sig', buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04);
ok('zip eocd sig', buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])));
fs.writeFileSync(new URL('./_test.zip', import.meta.url), buf);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
