# Input latency analysis (Phase 1)

Date: 2026-12-25. Scope: Phase 1 analysis only. No gameplay tuning, model, filter, physics or camera behaviour was changed in Phase 1. A measurement-only debug overlay was added (`Backquote` or `F3`).

> **Phase 2 update:** the throughput and responsiveness changes proposed here are implemented in commits `205c139`, `59370a2`, `039c3c7`, `31ad568`, `831b00c`, `6d94f5e` and `2596d6e`. See `docs/PHASE2_PERFORMANCE.md` for current settings, before/after 90% calculations, run instructions and the exact overlay/diagnostics fields to send. The baseline numbers in this file describe pre-Phase-2 code.

## 1. Docs verification

### `docs/ARCHITECTURE.md`

Verified against code:

- `Game.ts` phases `menu/calibration/countdown/race/finished`, shared input, timer, recovery, fullscreen, sidebar and modal lifecycle: **true** (`src/game/Game.ts:27-39,46-74`). `ResizeObserver` on `#main-view` updates renderer + camera aspect/projection (`Game.ts:33,35,39`).
- `Renderer.ts`: WebGL2 via Three `WebGLRenderer`, capped/adaptive pixel ratio, cached shadows (`Renderer.ts:10-19`). Minor doc discrepancy: adaptive multiplier floor is `.7`, but the final pixel-ratio clamp floor is `.65` (`Renderer.ts:16,18`), so the hard minimum is `.65`.
- `FlightController.ts`: automatic forward 8 m/s, turbo 12 m/s, body lateral steering, selected-hand altitude, limits and recovery: **true** (`RaceCourse.ts:5-11,16`; `FlightController.ts:28-46`; `docs/ARCHITECTURE.md:10`).
- `DroneCamera.ts`: FOV 55 normal / 63 turbo, third-person follow: **true** (`DroneCamera.ts:24`), but the follow itself has significant lag (see §3/§5).
- `RaceCourse.ts`: 10 ordered rings, separate finish, river-relative altitude: **true** (`RaceCourse.ts:24-50`; covered by core tests).
- `PoseTracker.ts`: shared camera, 640×480 mirrored letterboxed inference input, classic worker + main-thread fallback, GPU probe + CPU fallback: **true** (`PoseTracker.ts:8,17,21-56,58-83`; `public/pose-worker.js:1-30`). **Caveat:** the claimed 12–15 FPS scheduling is quantised by the 33 ms poll timer; the effective cadence is about 99 ms (~10 FPS), not 15 FPS (see §3 scheduling).
- `Steering.ts`: shoulders 11/12, hips 23/24, shoulder fallback, 7% dead zone, max 1, smoothing, calibration direction tests: **true** (`Steering.ts:8-25,38-77`).
- `HandControl.ts`: one selected hand, wrist/MCP palm centre, 5% dead zone, neutral altitude hold, confidence and `Closed_Fist` hysteresis: **true** (`HandControl.ts:5-67`).
- `TrackingTypes.ts`: shared output shape and hand types: **true** (`TrackingTypes.ts:1-6`).
- Control invariants 1–7: verified in code/tests (`Steering.ts:62-74`, `HandControl.ts:36-65`, `PoseTracker.ts:58-60`, `Game.ts:73-74`, core tests).
- Layout/grid/sidebar: verified (`src/style.css`, `Menu.ts:7-20`, browser test).

Not mentioned in docs / dead code found:

- `src/hand/HandTracker.ts` + `public/hand-worker.js` (uses local `hand_landmarker.task`, CPU-only) are **never instantiated**. `PoseTracker` is the only tracker used by `Game`.
- `src/hand/InputSmoothing.ts`, `src/hand/HandCalibration.ts`, `src/gameplay/LandingChallenge.ts` are unused dead code.
- `src/hand/GestureDetector.ts`'s landmark heuristic `gesture()`/`handData()` is only used by the dead `HandTracker`; the live path uses MediaPipe `GestureRecognizer` gesture labels.

### `docs/PERFORMANCE.md`

- Rendering/FPS/adaptive ratio/cached shadows: **true** with the `.65` vs `.7` minor discrepancy above (`Renderer.ts:15-19`, `World.ts:29`, `Vegetation.ts:57-110`).
- HUD throttled ~12 Hz: **true** (`Game.ts:101`, `.08 s`).
- Control smoothing wall-time capped at 250 ms, physics dt separate: **true** (`Game.ts:80`, `controlDt = min(rawDt, .25)`, `dt = min(rawDt, .05)`).
- Shared camera ideal 1280×720 @30 FPS, inference 640×480 mirrored/letterboxed: **true** (`Webcam.ts:9`; `PoseTracker.ts:17,58-60`).
- Pose Lite + GestureRecognizer independent 12–15 FPS, single scale then separate ImageBitmaps: **partly true**. Both are scheduled independently and `drawFrame` runs once per update (`PoseTracker.ts:61-75`), but the 33 ms timer in `Game.ts:39` quantises the 66.7–83.3 ms model intervals to ~99 ms (~10 FPS) (see §3).
- Worker uses local `vision_bundle.js` + SIMD/no-SIMD WASM: **true** (`PoseTracker.ts:21,52`; `public/wasm/vision_bundle.js` probes WebAssembly SIMD and `FilesetResolver.forVisionTasks` selects `vision_wasm_internal` vs `vision_wasm_nosimd_internal`; both files are present locally).
- GPU probe/CPU fallback, delegates/FPS in sidebar: **true** (`PoseTracker.ts:8,31-36,48,52`; `public/pose-worker.js:7-10,24-27`; `Game.ts:101`). Caveat: the probe only tests main-thread WebGL2; worker `OffscreenCanvas` WebGL can still fail and fall back to CPU, reported via `console.warn` + sidebar delegates.
- No footage uploaded/stored; stream/worker stopped when camera disabled or race exited: **true** (`Game.ts:61,66`, `PoseTracker.ts:86`, `Webcam.ts:20`).
- `npm test`: **23/23 pass** (ran).
- `npm run build`: **FAILS at baseline**, contrary to docs. `tsc --noEmit` reports errors only in the two unused dead files: `src/gameplay/LandingChallenge.ts:13` (`groundContact` missing) and `src/hand/InputSmoothing.ts:2,13-16` (removed `Axes`/settings fields). `npx vite build` and the live bundle succeed. This is pre-existing and will be cleaned up in Phase 2 (no behaviour change).

## 2. Full path traced (camera → screen)

1. `Webcam.start` requests `1280×720 ideal`, `30 FPS ideal/max` (`Webcam.ts:9`), attaches stream to `<video>`; `render video` preview is CSS-mirrored.
2. `Game` polls tracking every 33 ms (`Game.ts:39`) → `PoseTracker.update(video, trackingFps)`.
3. `PoseTracker.update` (`PoseTracker.ts:61-78`):
   - only considers a model if `!busy[model]` and its interval elapsed (`12–15 FPS`, clamp);
   - draws the current video frame once into a 640×480 2D canvas (mirrored, letterboxed 16:9→4:3) with `willReadFrequently:true` (`PoseTracker.ts:14-16,58-60`);
   - creates one `ImageBitmap` per due model and transfers it to the worker (`PoseTracker.ts:74`);
   - sets `busy[model]=true` until result arrives, so there is **no unbounded frame queue**.
4. `public/pose-worker.js` handles messages serially on one worker:
   - init creates `PoseLandmarker` (`pose_landmarker_lite.task`) and `GestureRecognizer` (`gesture_recognizer.task`) with GPU preferred/CPU fallback (`pose-worker.js:5-19`);
   - each `frame` runs `detectForVideo` or `recognizeForVideo` and posts `{landmarks|hands, latency, time, delegates}` (`pose-worker.js:20-27`);
   - on runtime GPU error recreates that model on CPU (`pose-worker.js:24`).
5. Main thread receives results in `PoseTracker.acceptPose/acceptHand`, records latency/FPS/timestamps (`PoseTracker.ts:44-57`).
6. Each rAF `Game.loop` (`Game.ts:80-102`): reads latest landmarks/hands (freshness gates: pose 1000 ms, hands 350 ms, `Game.ts:73-74`), draws preview, calls `SteeringController.update(points, hands, now, controlDt)` (`Steering.ts:38-73`), which:
   - body centre → `normalizedSteering` (dead zone, sensitivity) → exponential smoothing `tau = settings.bodySmoothing` (default `.14 s`) (`Steering.ts:19-25,66-70`);
   - `HandController.update` → altitude dead zone/sensitivity → exponential smoothing `tau = .14 s`, fist hysteresis 200 ms on/120 ms off (`HandControl.ts:5,43-65`).
7. `FlightController.update(dt, control, active)` (`Game.ts:87`; `FlightController.ts:24-47`):
   - lateral velocity exponential `tau = .18 s`, position integrates velocity;
   - vertical velocity exponential `tau = .16 s`;
   - roll `tau = 1/7 s`, pitch `tau = 1/4 s`.
8. `DroneCamera.update(dt, flight)` (`Game.ts:92`; `DroneCamera.ts:17-25`): camera position follows with rate `6/s` (`tau = 167 ms`), look-at with rate `8/s` (`tau = 125 ms`), FOV damp `3/s`.
9. `Renderer.render` draws at rAF rate (adaptive pixel ratio); `CameraPreview.draw` redraws 640×480 overlay every rAF with `shadowBlur:6` (`Game.ts:82`; `CameraPreview.ts:9-13`).

## 3. Checklist findings (confirmed / rejected, with evidence)

| # | Candidate cause | Verdict | Evidence |
|---|---|---|---|
| 1 | Worker frame queue of stale frames | **Rejected for unbounded queue; confirmed small serialisation wait** | `PoseTracker.ts:15,66-74`: per-model `busy` flags stop sending until result, so old ticks are dropped (latest-frame-only per model). However pose and hand share **one** worker and `onmessage` runs serially (`pose-worker.js:14-27`), so one model's frame can wait for the other model's inference (max 1 queued frame/model). `drawFrame` uses the fresh video frame at send time, not an old queued frame. |
| 2 | Which models run / unnecessary models | **Confirmed inefficiency** | Live models: `pose_landmarker_lite.task` (Pose Landmarker) and `gesture_recognizer.task` (GestureRecognizer = palm detector + hand landmarker + gesture classifier). **No face model runs.** Gesture output is only used for `Closed_Fist` turbo (`HandControl.ts:62`); an unused landmark heuristic already exists (`GestureDetector.ts:5-13`). `hand_landmarker.task` is present locally and used only by dead `HandTracker.ts`. |
| 3 | GPU vs CPU delegate, SIMD, fallbacks | **Confirmed risk / mostly working** | SIMD is auto-detected by MediaPipe's SIMD probe and local SIMD/no-SIMD WASM are both present (`public/wasm/vision_bundle.js`, `scripts/copy-wasm.mjs`). Main-thread `gpuAvailable()` rejects software renderers (`PoseTracker.ts:8`) and requests GPU (`PoseTracker.ts:31,52`). Worker creation falls back to CPU on creation error with `console.warn` (`pose-worker.js:7-10`), runtime error also switches to CPU (`pose-worker.js:24`), delegates are reported and shown in sidebar (`Game.ts:101`). Caveat: probe is main-thread only; worker OffscreenCanvas WebGL failure causes a CPU fallback. `HandTracker` fallback path is CPU-only but dead. Silent-ish: only console.warn + sidebar text; overlay now shows delegates. |
| 4 | Camera resolution/rate and frame copy cost | **Confirmed moderate cost; actual rate unmeasured** | `getUserMedia` uses `ideal 1280×720, max 30 FPS` (`Webcam.ts:9`); constraints are not exact, so actual could be lower/other. Inference canvas fixed 640×480 with `willReadFrequently:true` (CPU-backed 2D canvas), 16:9 letterboxed into 4:3 (640×360 content + 120 px bars) (`PoseTracker.ts:14-17,58-60`). Per due model: `createImageBitmap` + transfer (`PoseTracker.ts:74`); worker receives bitmap and MediaPipe re-uploads to GPU/CPU. Main-thread cost per tracking tick plus preview `shadowBlur` each rAF (`CameraPreview.ts:9-13`). No measurement of actual camera sensor/capture latency here. |
| 5 | Inference on main thread / blocking render loop | **Rejected in normal worker mode; confirmed in fallback** | Normal path uses classic Worker (`PoseTracker.ts:21-23,42`; `pose-worker.js`), inference off main thread. If `Worker`/`OffscreenCanvas`/`createImageBitmap` unavailable or worker init fails, `PoseTracker.update` runs `detectForVideo`/`recognizeForVideo` synchronously on main thread (`PoseTracker.ts:75-76`), blocking rAF/render for each inference. Main thread always does canvas draw + bitmap creation (`PoseTracker.ts:69-74`) and preview drawing (`Game.ts:82`). |
| 6 | Smoothing filters, dead zones, thresholds | **Confirmed major lag** | Body steering smoothing tau = `.14 s` default (`Settings.ts:6` → `Game.ts:42` → `Steering.ts:29,70`): 50% at 97 ms, 63% at 140 ms, **90% at 322 ms**. Hand altitude same tau `.14 s` (`HandControl.ts:28,59-60`). Dead zone: body 7% of shoulder width (`Steering.ts:8,22`), hand 5% of palm scale (`HandControl.ts:5,22`); full steering at 35% shoulder width (`Steering.ts:23`). Turbo: `Closed_Fist` must hold `fistOnMs=200 ms`, release `fistOffMs=120 ms` (`HandControl.ts:5,62-64`) — 200 ms delay to turbo on. Body loss grace 500 ms then 1 s neutral (`Steering.ts:8,67-69`); stale gates 1000/350 ms in `Game.ts:73-74`. Calibration thresholds only affect setup. |
| 7 | Flight physics + camera follow | **Confirmed major lag** | Lateral velocity first-order tau `.18 s` → **90% in 414 ms** (`FlightController.ts:11,36`); vertical tau `.16 s` → **90% in 368 ms** (`FlightController.ts:12,39`); roll tau 1/7 s → 329 ms 90% (`:13,45`); camera position follow rate 6/s → tau 167 ms → **384 ms 90%** (`DroneCamera.ts:4,22`); look rate 8/s → 288 ms 90% (`:5,24`); FOV rate 3/s → 768 ms 90% (`:6,24`). Cascade steering smoothing→lateral velocity **90% at 624 ms**; steering→camera **90% at 865 ms**. |
| 8 | Frame-rate dependent smoothing | **Rejected** | All filters use `1 - exp(-dt/tau)` / `MathUtils.damp` with wall-clock `dt`: `Steering.ts:70`, `HandControl.ts:59`, `FlightController.ts:36,39,45,46`, `DroneCamera.ts:22,24`, and `Game.ts:80` passes rAF `rawDt` capped `.25 s` to control and `.05 s` to physics. Independent of frame rate at normal FPS (caps only slow game/smoothing below 20 FPS / 4 FPS). |
| 9 | Scheduler / frame cadence (new finding) | **Confirmed** | `Game.ts:39` polls every 33 ms; model interval `66.7–83.3 ms` (`12–15 FPS`, `PoseTracker.ts:63`). Because the next poll after a send is 2 ticks = 66 ms (<66.7 ms), a model typically waits **3 ticks = 99 ms (~10.1 FPS)** for every setting 12–15 FPS. This adds ~16–33 ms average frame age and jitter vs intended 15 FPS, plus up to one poll interval (33 ms) of phase. `lastFrame.hand` offset only staggers start. |
| 10 | Exhibition identifiers / takeover (not latency but requirement) | **Confirmed gap** | Pose uses `numPoses:1` (`PoseTracker.ts:32,35`; `pose-worker.js:5`): MediaPipe picks one pose, no lock to main player; people behind can steal or jitter selection. `HandController.select` forever returns only the originally selected hand (`HandControl.ts:38`), so a new player with the other hand cannot take over until recalibration; fixed body neutral likewise biases a new player. Recalibrate button exists (`Menu.ts:19`, `Game.ts:47`), but no automatic takeover/re-lock. |

## 4. Debug overlay (added this phase)

Toggle with **` (Backquote)** or **F3**. It is hidden by default, does not capture pointer events and does not alter game logic. Files: `src/ui/DebugOverlay.ts`, `src/game/Game.ts` (render FPS, stats, key toggle, diagnostics fields), `src/hand/PoseTracker.ts` (inference ms, capture/receive timestamps), `src/hand/Webcam.ts` (rVFC camera FPS), `src/drone/FlightController.ts` + `DroneCamera.ts` (exported existing time constants used for T90 readout, no numeric change), `src/style.css` (overlay style).

Shows live:

- camera FPS + actual `videoWidth×videoHeight`; inference canvas 640×480; target FPS
- inference ms (pose/hand) and inference FPS (pose/hand)
- frame age (pose/hand) = `now − capture timestamp`, with capture and receive timestamps, plus max age of the input currently driving control
- render FPS, pixel ratio, phase, tracking/worker state
- delegates (GPU/CPU) for pose/hand
- smoothing 90% time (body/hand from live `steering.smoothing`), physics 90% (lateral/vertical velocity), cascade 90% (body→lateral velocity, hand→vertical velocity), camera 90% (follow/look), and total body→camera 90%, computed analytically/numerically from the live tuning constants.

Diagnostics gained fields: `poseInference`, `handInference`, `poseFps`, `handFps`, `cameraFps`, `renderFps`, `poseAge`, `handAge`, `debug`.

Checks run here: `npm test` 23/23 pass; `npx vite build` success; `tsc --noEmit` has only the pre-existing dead-file errors listed in §1. Physical webcam/GPU cannot be exercised in this environment.

## 5. Causes ranked by added latency (with proposed fixes)

> `calculated` = derived deterministically from code constants; `measured` = executed here (tests/build) or exact code timing; `estimated` = depends on target hardware/webcam and must be confirmed with the overlay.

| Rank | Cause | Added latency | Basis | Proposed Phase 2 fix |
|---|---|---|---|---|
| 1 | Flight lateral velocity filter (`tau .18 s`) | **414 ms** to 90% (180 ms to 63%) | calculated (`FlightController.ts:11,36`) | Lower `tau` to ~`.06–.08 s` (90% ~138–184 ms) and/or direct velocity with light damping; keep acceleration non-instant to avoid jitter. Centralise tuning. |
| 2 | Camera follow (`rate 6/s` pos, `8/s` look) | **384 ms** pos / **288 ms** look to 90%; adds to physics cascade → **865 ms** total to camera 90% | calculated (`DroneCamera.ts:4-6,22-24`) | Raise follow rates to ~12–16/s (90% ~144–192 ms), look ~14–16/s; optionally deadband/smart follow so small jitter is ignored without adding step lag. |
| 3 | Input exponential smoothing (body & hand, `tau .14 s`) | **322 ms** to 90% (140 ms to 63%) each axis | calculated (`Steering.ts:29,70`; `HandControl.ts:28,59-60`) | Replace fixed heavy EMA with One Euro filter (adaptive: fast response on large/fast motion, jitter suppression at rest), tune min cutoff/beta with overlay; keep a small configurable fallback tau ~`.03–.05 s` (90% 69–115 ms). |
| 4 | Scheduler poll quantisation (`setInterval 33 ms` + 66.7/83.3 ms target) | **~16–33 ms average extra frame age; up to ~66 ms worst**; effective ~10 FPS instead of 15 | calculated (`Game.ts:39`, `PoseTracker.ts:63-68`) | Drive tracking from `requestVideoFrameCallback`/rAF with latest-frame-only (already per-model busy); remove 33 ms timer and derive due time from actual model frame arrival; consider 30 FPS pose or fully continuous latest frame. |
| 5 | Shared worker serialisation + inference latency | **0–one model inference per frame wait**; GPU estimate **~10–30 ms** total/frame, CPU fallback **~100–300 ms** | estimated (`pose-worker.js:14-27`; measure INFER ms / DELEGATES via overlay) | Verify GPU delegates on target; split pose/hand into separate workers or stagger; if GPU unavailable fix worker WebGL; switch hand model (below). |
| 6 | Hand model choice: `GestureRecognizer` vs `HandLandmarker` | **~5–20 ms/frame estimated** (classifier + larger task 8.37 MB vs 7.82 MB) | estimated (`PoseTracker.ts:21,35`; `HandControl.ts:62`) | Use local `hand_landmarker.task` + existing landmark fist/open heuristic (`GestureDetector.ts`), preserving `Closed_Fist` confidence/hysteresis semantics; measure INFER before/after. |
| 7 | Camera capture pipeline + frame copy/transfer | Sensor/pipeline **~20–80 ms estimated** (uncontrollable part); main-thread draw/copy **~2–8 ms/tick estimated** | estimated (`Webcam.ts:9`, `PoseTracker.ts:14-17,58-60,69-74`) | Request lower capture resolution (`640×480`/`960×540` ideal, keep 30 FPS max); lower inference canvas to 320×240 (same 4:3 letterbox); avoid `willReadFrequently` if A/B shows it hurts; reuse/transfer efficiently; measure camera FPS/age. |
| 8 | Dead zones / thresholds / turbo hysteresis | Body dead zone spatial ~0–60 ms while crossing (estimated; 7% shoulder width); hand 5%; **turbo on 200 ms / off 120 ms exact**; body hold 500 ms grace, stale gates 1 s/350 ms | calculated thresholds (`Steering.ts:8,22,67-69`; `HandControl.ts:5,22,62-64`; `Game.ts:73-74`) | Keep core test-pinned values initially (tests assert 7% dead zone and 200 ms fist-on); with approval tune dead zone to ~4–5% and fist-on to ~80–100 ms with hysteresis, centralising values; reduce stale gates only if tracking confidence is reliable. |
| 9 | Main-thread fallback / preview overhead | Worker mode ~0 inference blocking; fallback **~100–300 ms + render stall** estimated; preview `shadowBlur` **~0.5–3 ms/frame** estimated | estimated (`PoseTracker.ts:75-76`; `Game.ts:82`; `CameraPreview.ts:9-13`) | Ensure worker mode on exhibition machine; skip `CameraPreview.draw` when hidden/offline; remove per-stroke `shadowBlur` or draw only when preview visible; if worker init fails surface warning instead of silently running heavy CPU main-thread inference. |
| 10 | Frame-rate dependent smoothing | **0 ms** (rejected) | calculated all filters use `exp(-dt/tau)` (`Steering.ts:70`, `HandControl.ts:59`, `FlightController.ts:36,39,45-46`, `DroneCamera.ts:22,24`) | Keep time-based filters; only replace heavy EMA with One Euro. |

### Cumulative steering path (default settings, before fixes)

- Frame age at input use (capture→result→rAF): **~50–130 ms** typical (scheduler quantization + inference + worker wait + rAF; actual depends on hardware; camera sensor latency before capture adds ~20–80 ms estimated).
- Input smoothing: 63% **140 ms**, 90% **322 ms**.
- Physics lateral velocity: 63% **180 ms**, 90% **414 ms**.
- Camera follow: 90% **384 ms**; combined body input→lateral velocity 90% **624 ms**, body input→camera 90% **865 ms**.
- So full visual settling after a body step is roughly **1 s+** before camera/hardware pipeline is even counted; the dominant controllable pieces are physics (414 ms) + camera (384 ms) + smoothing (322 ms).

## 6. Exhibition robustness (also for Phase 2)

- Main-player lock: currently `numPoses:1` with no identity/continuity lock (`PoseTracker.ts:32`; `pose-worker.js:5`). Proposal: detect up to 2–3 poses and pick/lock the main player by largest shoulder width + continuity to previous body box with hysteresis; ignore smaller/distant background people; auto-recover lock after body loss. Measure cost of `numPoses>1`.
- New player takeover without restart: currently hand selection is permanently locked (`HandControl.ts:38`), and body neutral is fixed from calibration (`Steering.ts:36,66`). Proposal: after prolonged confirmed loss of the selected hand/body (e.g. >2 s, hysteresis), re-arm hand selection/lock and trigger an automatic re-calibration prompt/neutral reset (keeping the existing recalibrate button as fallback); ensure a new player's first neutral/left/right tests run without page reload, and keep existing core hand-lock test semantics for immediate loss.

## 7. What to run on the exhibition laptop and send back

I cannot run a physical webcam or the RTX 3050 GPU here. On the target machine:

1. `npm install` (once), then `npm run dev` (or `npm run build` + `npm run preview`). Open the local URL in Chrome/Edge with **hardware acceleration enabled**. Confirm `chrome://gpu` says WebGL2 is hardware accelerated.
2. Enable camera, press **`** (backquote) or **F3** to show the overlay. Start calibration/race and move your body left/right normally for 10–15 s.
3. Send a screenshot or the text of these overlay lines:
   - `CAMERA … fps video …` (actual capture FPS/resolution)
   - `INFER ms pose … hand …` and `INFER fps pose … hand …`
   - `FRAME AGE body … cap/rx` and `FRAME AGE hand … cap/rx`, `INPUT AGE …`
   - `RENDER … fps`, `DELEGATES pose … hand …`, `worker …`
   - `SMOOTH 90% …`, `PHYSICS 90% …`, `CASCADE 90% …`, `CAMERA 90% …`
4. Also paste the output of this in DevTools console after ~10 s of movement:
   `JSON.stringify(window.__SKYRUN__.diagnostics)`
   (it includes `cameraFps`, `renderFps`, `poseInference`, `handInference`, `poseFps`, `handFps`, `poseAge`, `handAge`, `delegates`, `worker`).
5. Please note whether `DELEGATES` shows `GPU` or `CPU` for pose/hand, and any console warnings containing `GPU unavailable, falling back to CPU` or `Tracking worker unavailable`.
6. While watching the overlay, have another person stand behind you and move, then have a new person try to take over; report whether steering/hand lock jumps or gets stuck.

## 8. Phase 2 status

Implemented in Phase 2 (each as a separate commit, see `docs/PHASE2_PERFORMANCE.md`): dead-code cleanup before Step 1; Step 1 `?lite=1` low-performance mode and actual-render FPS tracking; Step 2 hand inference at ~5 FPS in lite mode (normal/exhibition mode uses the pose rate); Step 3 configurable capture/inference resolution (normal 1280×720/640×480, lite 640×480/320×240, `?capture=`/`?infer=` overrides); Step 4 `?delegate=cpu`/`gpu` override and verifiable backend reporting; Step 5 central tuning module and One Euro input smoothing; Step 6 faster flight lateral/vertical physics; Step 7 tighter camera follow/look/FOV response.

Still open for later: scheduler cadence (Phase 1 finding #9), HandLandmarker model swap, exhibition main-player lock and automatic new-player takeover without reload, and optional dead-zone/fist hysteresis tuning with approval.
