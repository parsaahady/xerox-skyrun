import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const source = fileURLToPath(new URL('node_modules/@mediapipe/tasks-vision/wasm/', root));
const target = fileURLToPath(new URL('public/wasm/', root));
if (!existsSync(source)) throw new Error('MediaPipe WASM not found. Run npm install first.');
mkdirSync(target, { recursive: true });
// SIMD and no-SIMD builds are retained for browser compatibility. No CDN at runtime.
for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm']) {
  if (existsSync(`${source}/${name}`)) cpSync(`${source}/${name}`, `${target}/${name}`);
}
cpSync(fileURLToPath(new URL('node_modules/@mediapipe/tasks-vision/vision_bundle.cjs', root)), `${target}/vision_bundle.js`);
console.log('Local MediaPipe WASM ready.');
