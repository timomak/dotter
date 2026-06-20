# dotter

### ▶ Live app: **https://timomak.github.io/dotter/**

A browser-based **dithering & halftone image studio** — a web reimagining of the
[Dithertone Pro](https://www.doronsupply.com/product/dithertone-pro) Photoshop
plugin's core workflow. Everything runs locally in the browser using the Canvas
API; **no server, no build step, and your images never leave your device.**

## Run it

Just open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari):

```
open index.html        # macOS
# or double-click the file
```

To serve it (optional, e.g. for the clipboard API on some browsers):

```
python3 -m http.server 8000   # then visit http://localhost:8000
```

To host it as a real website, drop these three files (`index.html`, `styles.css`,
`app.js`) on any static host — Cloudflare Pages, Netlify, GitHub Pages, S3, etc.

## What it does (mapped to Dithertone Pro)

| Dithertone Pro | dotter |
| --- | --- |
| 33–40+ dithering algorithms | **23 algorithms** — 15 error-diffusion (Floyd–Steinberg, Jarvis, Stucki, Atkinson, Burkes, Sierra ×3, Stevenson–Arce, Fan, Shiau–Fan ×2, …), 6 ordered (Bayer 2/4/8/16, clustered-dot, line screen), threshold & random |
| Color modes: Mono / Tonal / Indexed / RGB | **Mono** (ink/paper + threshold), **Tonal** (2–8 tone mapping, shadows→highlights), **Indexed** (palette dithering), **RGB** (per-channel bit reduction) |
| Tri-tone tonal mapping | Tonal mode with 2–8 editable tone colors |
| Indexed color, up to 64 colors from image | Palette extraction via **median cut** (2–64 colors), 16 built-in palettes, full swatch editor |
| Halftone angles 0° / 22.5° / 45°, color separation | **Halftone mode** — circle/square/diamond/ellipse/line/cross dots, free screen angle, mono or **CMYK separation** |
| Brightness, Contrast, Blur, Sharpen, Noise, Denoise | All present, plus Saturation, applied in real time |
| DPI-based scaling / smart resampling | **Pixel size** (dot scale) + smooth/pixel-perfect resampling + export scale |
| Batch render | **Batch tab** — drop many images, process all with current settings, download as ZIP |
| Presets | Copy / download / import presets as JSON, plus 13 built-in looks |

## Using it

- **Single:** Upload (or drag-drop) an image, pick a color mode, choose a dithering
  algorithm, and tweak. The preview updates live. *Show original* compares;
  *1:1* views at actual pixels; *Sample image* loads a built-in test image.
- **Presets:** *Built-in looks* dropdown applies a full style. *Copy* puts the
  current settings JSON on your clipboard (and in the text box); *Download* saves
  a `.json`; *Import* / *Apply pasted JSON* load one back.
- **Export:** Choose PNG/JPEG/WebP and a scale, then *Download edited image*. Output
  is rendered at full resolution (the live preview is capped for speed but is
  pixel-for-pixel identical because the dither grid is anchored to the source).
- **Batch:** Switch to the *Batch* tab, add images, *Process all*, then
  *Download ZIP* (the ZIP also includes the preset used, for reproducibility).

## How it works

The pipeline downsamples the source to a "dither grid" (size = source ÷ pixel
size), applies pre-processing (brightness/contrast/saturation/blur via canvas
filters; sharpen/denoise/noise/invert via convolution), runs the selected
dithering/quantization, then upscales the grid with nearest-neighbor for crisp
dots. Anchoring the grid to the *source* dimensions keeps the preview WYSIWYG with
the full-resolution export. Halftone is rendered directly at output resolution
with rotated dot screens (CMYK uses classic 15°/75°/0°/45° plate angles).

## Files

- `index.html` — markup
- `styles.css` — UI theme
- `app.js` — the whole engine (dithering, halftone, palette extraction, presets, batch, ZIP)
- `selftest.mjs` — Node self-test for the DOM-free core (`node selftest.mjs`): verifies
  CRC32, Bayer generation, error-diffusion output, palette nearest-color, median cut,
  and ZIP structure. All 16 checks pass.
