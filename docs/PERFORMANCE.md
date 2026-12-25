# Performance and verification

## Rendering

- Game target: 60 FPS. The canvas fills only `#main-view`; `ResizeObserver` updates drawing buffer and camera aspect/projection when the sidebar/window changes.
- Default pixel ratio: `min(devicePixelRatio, 1.5)`; Low caps at 1. Adaptive rendering lowers the ratio after sustained slow frames (0.7 floor).
- Existing instanced vegetation, batched static structures/drone and cached shadows are retained. Low/Medium/High change vegetation/shadows immediately.
- HUD updates are throttled to ~12 Hz; control smoothing uses wall time capped at 250 ms, independent from the physics time step.

## Tracking

- Shared camera: ideal 1280×720, 30 FPS capture; inference is 640×480, mirrored and letterboxed to preserve the full frame.
- Pose Lite and GestureRecognizer each target 12–15 FPS (configurable; default 15). The classic worker schedules them independently; a single camera frame is scaled once, then separate ImageBitmaps are sent.
- Worker uses local `vision_bundle.js` and local SIMD/no-SIMD WASM. Main-thread fallback is throttled if workers/OffscreenCanvas are unavailable.
- GPU is probed for compatibility; software renderers select CPU. GPU creation/inference errors fall back to CPU. Delegates and measured FPS are shown in the sidebar.
- No footage or landmarks are stored or uploaded. Stream and worker stop when camera is disabled or the race is exited.

## Tests

- `npm test`: 23 core tests for body directions/dead zone/loss, hand selection/confidence/altitude, turbo hysteresis, simultaneous output, calibration, course, exact crossings, scoring, timer, flight, collision and recovery.
- `npm run build`: strict TypeScript and Vite production build.
- `tests/browser.mjs`: optional Playwright (not a project dependency). It verifies the independent grid and 4:3 contain preview, fake webcam/worker/model loading, settings persistence/defaults, body+hand calibration and left/right tests, synthetic combinations, turbo/FOV, pause, scoring, recovery, recalibration, finish/restart, fullscreen, mobile collapse and ResizeObserver. It asserts there are no external runtime requests or page errors.

## Hardware limitation

Physical webcam and RTX 3050 hardware were not available in the development sandbox. Headless Chromium uses SwiftShader and CPU MediaPipe; its measured FPS and model latency are not representative of the target Windows 11/i5-13450HX/RTX 3050 6 GB/16 GB machine. Synthetic landmarks verify mapping and integration, not real human recognition accuracy or laptop performance.
