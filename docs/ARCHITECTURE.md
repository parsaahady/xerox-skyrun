# Architecture

XEROX SKYRUN is the existing lightweight Three.js 0.180.0 / TypeScript 5.9.3 / Vite 7.3.8 project. It retains the procedural valley and drone; no new engine, React, Python, physics engine or cloud tracking is used.

## Runtime

- `src/game/Game.ts`: `menu`, `calibration`, `countdown`, `race`, `finished`; shared input, timer, recovery, fullscreen, sidebar collapse and modal lifecycle. It observes `#main-view` with `ResizeObserver` and updates renderer drawing buffer plus camera aspect/projection. URL launch flags are parsed in `src/game/LaunchOptions.ts` (`?lite=1`, `?delegate=cpu|gpu`). In lite mode the simulation/input loop stays on rAF while `renderer.render` is capped at 30 fps and counted separately from loop FPS.
- `src/game/Renderer.ts`: WebGL 2, capped/adaptive pixel ratio, quality presets and cached shadows. `?lite=1` forces low quality, antialiasing off, shadows off and pixel ratio `min(dpr, .7)` with adaptive multiplier floor `.5`.
- `src/game/Scene.ts`, `World.ts`: terrain, vegetation, water, village, lighting and birds; lite variants reduce terrain/river segments and vegetation/water detail (no waterfall/bump).
- `src/game/Tuning.ts`, `Smoothing.ts`: single source of truth for input/physics/camera tuning and the shared One Euro input filter and 90% step-response calculations.
- `src/drone/FlightController.ts`: automatic forward 8 m/s, turbo 12 m/s by default, body lateral steering, selected-hand altitude, limits and safe checkpoint recovery; lateral/vertical response constants come from `Tuning.ts`.
- `src/drone/DroneCamera.ts`: third-person follow camera; FOV 55 normal, 63 turbo; follow/look/FOV rates come from `Tuning.ts`.
- `src/gameplay/RaceCourse.ts`: sampled path, 10 ordered rings, separate finish, altitude reference and configurable speed/altitude constants.
- `src/gameplay/Checkpoints.ts`, `RingGate.ts`: previous-to-current plane intersection, inside-radius test and exact-once scoring.
- `src/gameplay/RaceState.ts`: monotonic timer, exact score formula and result.
- `src/hand/PoseTracker.ts`: shared camera, mirrored letterboxed inference input (configurable resolution), Pose and GestureRecognizer scheduling from `Tuning.ts`; hand runs at the pose rate normally and ~5 FPS only in lite mode; classic worker and main-thread fallback; requested/active delegate tracking with GPU probe, CPU fallback and backend notes. `src/hand/Delegate.ts` holds the shared delegate policy.
- `src/hand/Webcam.ts`: requests the configured capture size (normal default 1280×720 16:9, lite default 640×480 4:3) at 30 fps max.
- `src/hand/Steering.ts`: shoulders 11/12 and hips 23/24, shoulder fallback, 7% dead zone, maximum 1, One Euro smoothing and calibration direction tests.
- `src/hand/HandControl.ts`: one selected hand, stable wrist/MCP palm center, 5% dead zone, neutral altitude hold, One Euro smoothing, confidence and `Closed_Fist` hysteresis.
- `src/game/LaunchOptions.ts`: parses `?lite=1`, `?delegate=cpu|gpu`, `?capture=WxH` (320..1920 × 240..1080) and `?infer=WxH` (160..960 × 120..720). Normal defaults are 1280×720 capture / 640×480 inference so a player at ~2 m remains reliable; lite defaults are 640×480 capture / 320×240 inference. The tracking side labels update to the active sizes.
- `src/hand/TrackingTypes.ts`: shared output `{ steering, verticalInput, turbo, trackingValid }` and hand data types.
- `src/ui/`: independent grid/sidebar, 4:3 contain preview, cyan landmarks/statuses, HUD, settings, debug overlay and illustrated instructions.

## Control invariants

1. Body and hand are simultaneous; there is no exclusive mode and no right-wrist-only steering.
2. The capture canvas is mirrored before inference, so model coordinates match the mirrored preview. The camera frame is letterboxed (aspect-preserving) into the configured inference canvas (normal 640×480, lite 320×240), preserving the full frame.
3. `trackingValid` is true when body or selected hand is valid. Body loss preserves steering briefly; hand loss zeros altitude input and turbo immediately.
4. Hand selection is locked during calibration. If two hands are visible, the user chooses; the unselected hand cannot take over after loss.
5. `Closed_Fist` is turbo only; it never pauses or hovers. Open/other gestures use a short 120 ms off hysteresis; loss is immediate.
6. Altitude is relative to `altitudeReference(z) = max(0, waterY(z)-1.3)`. The river rises 9 m toward the finish, so rings and safe positions rise with it; min/default/max remain 3/6/10.
7. Ring score is exactly once per gate; finish is separate and requires all ten. Recovery preserves score, gates, timer, checkpoint progress and safe altitude.

## Layout

`#app` uses CSS Grid: topbar, `#main-view` and independent `#camera-card`. Sidebar width is `clamp(320px,32vw,560px)`; it is not positioned over the canvas. On small screens it collapses to a toggle and expands as a separate grid row. Fullscreen targets `#app`, preserving the grid.
