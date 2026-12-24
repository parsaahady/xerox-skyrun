# Architecture

XEROX SKYRUN is a lightweight Three.js arcade race. It keeps the existing procedural valley and drone assets; gameplay is intentionally single-axis.

## Runtime

- `src/game/Game.ts`: phase state (`menu`, `calibration`, `countdown`, `race`, `finished`), render loop, camera lifecycle, pause, recovery and result integration.
- `src/game/Renderer.ts`: WebGL 2, capped/adaptive pixel ratio, ResizeObserver-driven size updates.
- `src/game/Scene.ts`, `World.ts`: existing terrain, vegetation, water, village, lighting and birds.
- `src/drone/FlightController.ts`: constant forward movement, fixed/automatically maintained altitude, horizontal steering, exponential lateral smoothing, capped speed and soft recovery.
- `src/drone/DroneCamera.ts`: close third-person follow camera; drone remains visible.
- `src/gameplay/RaceCourse.ts`: sampled gentle path and configurable speed/altitude/ring/target constants.
- `src/gameplay/Checkpoints.ts`, `RingGate.ts`: ordered unique gates, previous-to-current plane intersection and exact-once scoring; distinct finish gate.
- `src/gameplay/RaceState.ts`: monotonic timer, score formula and rating thresholds.
- `src/hand/PoseTracker.ts`: local Pose Landmarker Lite in a classic Web Worker; main-thread fallback if workers are unavailable. Inference is capped near 15 FPS and independent from rendering.
- `src/hand/Steering.ts`: shoulders 11/12 and hips 23/24; shoulder fallback; right wrist 16 in One Hand mode; calibrated dead zone and exponential smoothing.
- `src/ui/`: menu, minimal race HUD, settings, illustrated instructions, resizable camera preview and results.

## Input and scoring invariants

1. Visual right is positive steering; raw camera pixels are inferred so anatomical right wrist remains landmark 16, then x coordinates are mirrored to match the preview.
2. The only player flight axis is horizontal steering in [-1, 1]. Forward speed and altitude are automatic.
3. A ring is awarded only when the previous/current segment crosses its plane inside the acceptable radius. Duplicate and out-of-order crossings do not score.
4. Finish is a separate plane; it completes only after all ten rings are collected.
5. Recovery preserves collected gates, score and timer; only ground and a wide safety boundary are colliders.

## Removed legacy systems

Free Flight, Landing Challenge, four-axis hand control, Mode 2, FPV, telemetry, inversion/throttle/altitude settings, gestures and the old Hand Landmarker model/worker were removed.
