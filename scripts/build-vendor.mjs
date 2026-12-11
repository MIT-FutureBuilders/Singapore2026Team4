// Copies the on-device ML runtimes and the Supabase client into public/vendor so the
// app loads them from its own origin (works offline, no third-party CDN).
// Runs on `npm run build` (Vercel runs it on every deploy) and before `npm start`.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const out = 'public/vendor';
await rm(out, { recursive: true, force: true });
await mkdir(`${out}/ort`, { recursive: true });
await mkdir(`${out}/ort-tf`, { recursive: true });

// 1. ONNX Runtime Web for the YOLO item detector (WebGPU with WASM fallback).
const ort = 'node_modules/onnxruntime-web/dist';
for (const f of ['ort.webgpu.min.mjs', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  await cp(`${ort}/${f}`, `${out}/ort/${f}`);
}

// 2. transformers.js for CLIP, bundled with the ONNX Runtime build it was made for.
const tfOrt = 'node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist';
for (const f of ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) {
  await cp(`${tfOrt}/${f}`, `${out}/ort-tf/${f}`);
}
await build({
  entryPoints: ['node_modules/@huggingface/transformers/dist/transformers.web.js'],
  bundle: true, format: 'esm', minify: true, platform: 'browser', target: 'es2022',
  outfile: `${out}/transformers.mjs`, logLevel: 'warning',
});

// 3. MediaPipe face detector runtime (the small face model itself downloads on first use).
await mkdir(`${out}/mediapipe`, { recursive: true });
const mp = 'node_modules/@mediapipe/tasks-vision';
await cp(`${mp}/vision_bundle.mjs`, `${out}/mediapipe/vision_bundle.mjs`);
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) await cp(`${mp}/wasm/${f}`, `${out}/mediapipe/wasm/${f}`, { recursive: true });

// 4. Supabase client.
await build({
  stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: '.', loader: 'js' },
  bundle: true, format: 'esm', minify: true, platform: 'browser', target: 'es2020',
  outfile: `${out}/supabase.mjs`, logLevel: 'warning',
});
console.log('vendor files written to public/vendor');
