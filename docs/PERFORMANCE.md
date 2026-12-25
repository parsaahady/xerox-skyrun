# Performance and verification

## Rendering

- Game target: 60 FPS on normal mode; `?lite=1` caps actual `renderer.render` calls at 30 FPS for the target Intel integrated GPU while simulation/input/control stay on rAF. The debug overlay (`Backquote`/`F3`) shows `RENDER renderFps` (actual renders) and `loop` (rAF cadence).
- Canvas fills only `#main-view`; `ResizeObserver` updates drawing buffer and camera aspect/projection when the sidebar/window changes.
- Default pixel ratio: `min(devicePixelRatio, 1.5)` (Low caps at 1), adaptive multiplier floor `.7`, final clamp floor `.65`. Lite mode caps pixel ratio at `min(dpr, .7)` with adaptive multiplier floor `.5`.
- Existing instanced vegetation, batched static structures/drone and cached shadows are retained in normal mode. Low/Medium/High change vegetation/shadows immediately; lite mode forces low quality, disables antialiasing/shadows, removes terrain bump, uses 50 terrain segments, 48 river segments, a simple water shader without waterfall/foam, 140 trees, 180 grass, 24 rocks and 30 bushes.
- HUD updates are throttled to ~12 Hz; control smoothing uses wall time capped at 250 ms, independent from the physics time step. Input smoothing is One Euro adaptive (base tau from settings, beta `.45`, derivative cutoff `1 Hz`); flight lateral/vertical tau `.07 s`, roll/pitch rates 12/10; camera follow/look/FOV rates 14/16/6. All tuning lives in `src/game/Tuning.ts`; 90% readouts are in the debug overlay.
- Offline operation: all models, WASM and assets are served locally; no external runtime requests or cloud tracking are used.

## Tracking

- Shared camera: normal/exhibition default requests 1280×720 ideal at 30 FPS max and uses a 640×480 inference canvas for reliable recognition at ~2 m. `?lite=1` defaults to 640×480 capture and 320×240 inference. Both are configurable with `?capture=WxH` and `?infer=WxH`; the inference canvas is mirrored and letterboxed to preserve the full frame, and active sizes are shown in the tracking sidebar and overlay.
- Pose Lite targets 12–15 FPS (configurable; default 15). GestureRecognizer hand inference runs at the same rate as pose normally (for responsive hand altitude) and is throttled to ~5 FPS only in `?lite=1`. Both use the shared classic worker with per-model busy flags and separate ImageBitmaps; no unbounded frame queue.
- Worker uses local `vision_bundle.js` and local SIMD/no-SIMD WASM. Main-thread fallback is throttled if workers/OffscreenCanvas are unavailable.
- Delegate selection: `?delegate=cpu` forces CPU, `?delegate=gpu` forces a GPU attempt with CPU fallback, and default `auto` probes WebGL2 and rejects software renderers (SwiftShader/llvmpipe) in main thread and worker. The overlay/diagnostics report requested vs active delegate, fallback notes, and GL renderer/vendor string; a bare `GPU` label is not trusted alone.
- No footage or landmarks are stored or uploaded. Stream and worker stop when camera is disabled or the race is exited.

## Tests

- `npm test`: **30/30 pass** — core tests for body directions/dead zone/loss, hand selection/confidence/altitude, turbo hysteresis, simultaneous output, calibration, course, exact crossings, scoring, timer, flight response/collision/recovery, One Euro filtering/step response, launch options/resolutions and delegate policy.
- `npm run build`: strict TypeScript and Vite production build (passes).
- `tests/browser.mjs`: optional Playwright (not a project dependency). It verifies the independent grid and 4:3 contain preview, fake webcam/worker/model loading, settings persistence/defaults, body+hand calibration and left/right tests, synthetic combinations, turbo/FOV, pause, scoring, recovery, recalibration, finish/restart, fullscreen, mobile collapse and ResizeObserver. It asserts there are no external runtime requests or page errors.
- Physical target measurements are collected with the debug overlay; see `docs/PHASE2_PERFORMANCE.md` for the exact lines and diagnostics fields to send.

## Hardware limitation

Physical webcams and the target machines (exhibition RTX 3050 laptop and IdeaPad 3 15IAU7) were not available in the development sandbox. Headless Chromium/SwiftShader and CPU MediaPipe measurements are not representative of either target machine. Synthetic landmarks verify mapping and integration, not real recognition accuracy or target FPS/latency; confirm with `docs/PHASE2_PERFORMANCE.md`.
