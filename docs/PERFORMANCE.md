# Performance and verification

## Rendering

- Canvas is 100vw × 100vh with no scrollbars; `ResizeObserver` updates renderer size and camera aspect/projection.
- Default pixel ratio is `min(devicePixelRatio, 1.5)` (Low caps at 1). Adaptive rendering lowers the ratio after sustained slow frames, with a 0.7 floor.
- Existing instanced vegetation, batched static structures/drone and cached shadows are retained.
- Low/Medium/High are real presets: vegetation density and shadow map/shadow enablement change immediately.
- Race HUD updates are throttled to ~12 Hz; render and inference are separate.

## Pose inference

- Official Pose Landmarker Lite (~5.5 MB), CPU delegate, `numPoses: 1`, 640×480 input, target ~15 FPS.
- Classic worker loads local WASM and runtime from `public/wasm/`; no CDN at runtime.
- Worker fallback to throttled main-thread inference is available when workers/OffscreenCanvas are unavailable.
- Camera stream and worker are stopped when disabled or when leaving the race.

## Tests

- `npm test`: 13 automated core tests covering steering, course, exact crossing/duplicates/outside, finish, formula, timer, flight, collisions and recovery.
- `npm run build`: strict TypeScript and Vite production build.
- `tests/browser.mjs`: optional Playwright browser test (not a project dependency), including fake webcam/worker, settings persistence/restore, calibration/countdown, synthetic body and wrist directions, race scoring/finish, recovery, camera stop and resize.

Physical webcam and RTX 3050 hardware were not available in the development sandbox. Headless Chromium uses SwiftShader; its frame rate is not representative of the target Windows 11/i5-13450HX/RTX 3050 machine.
