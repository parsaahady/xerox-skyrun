# Phase 2 performance and responsiveness changes

Performance targets: exhibition runs on the RTX 3050 laptop in normal mode; the lower-spec IdeaPad 3 15IAU7 (Ubuntu, Intel integrated graphics, Firefox) uses lite mode. Baseline reported on the IdeaPad with the debug overlay before Phase 2: render **4.5–10 fps**, pose inference **148–255 ms**, hand inference **204–262 ms**, overall inference **2.3–2.6 fps**, input age **450–690 ms**. Target: **render ≥ 30 fps** in lite mode and **input age < 200 ms**. Normal exhibition mode keeps full-rate hand inference and 1280×720/640×480 tracking; lite mode trades hand cadence and resolution for throughput.

All changes are local/offline; no external requests or cloud tracking were added. Build passes (`npm run build`) and `npm test` passes **28/28**. Physical webcam and Intel GPU measurements must be collected on the target laptop with the overlay below.

## What changed

| Step / fix | Commit | Change | Expected / calculated effect |
|---|---|---|---|
| 1. Lite mode | `205c139` | `?lite=1` (also `?lite=true`): disables antialiasing and shadows, forces low quality, caps pixel ratio at `min(dpr, .7)` with adaptive multiplier floor `.5`; lite terrain 50 segments/no bump, river 48 segments with simple shader/no waterfall, trees 140, grass 180, rocks 24, bushes 30, lower-poly canopies; skips `renderer.render` above 30 fps while input/simulation stay on rAF. Overlay now counts actual render calls (`renderFps`) and separate rAF cadence (`loopFps`). | Removes shadow, MSAA, overdraw and pixel-fill cost on Intel integrated graphics; 30 fps render cap verified by `RENDER`. |
| 2. Hand cadence | `59370a2` (revised: lite-only) | Hand (`GestureRecognizer`) runs at ~5 fps **only in `?lite=1`**; normal/exhibition mode restores the previous hand rate (same as pose, 12–15 fps configurable). Busy flags and latest-frame-only scheduling are preserved. Overlay shows pose/hand targets and separate inference FPS. | Lite mode frees ~2/3 of hand inference slots for pose; normal mode keeps altitude/turbo responsive at the full tracking rate. |
| 3. Configurable resolution | `039c3c7` + configurable commit | Normal/exhibition defaults restored to 1280×720 capture and 640×480 inference (reliable at ~2 m); lite defaults to 640×480 capture and 320×240 inference. `?capture=WxH` and `?infer=WxH` override either (safe bounds), mirrored/letterboxed, and sidebar/overlay show active sizes. | Lite keeps the 25%-area shortcut on Intel; exhibition keeps full tracking detail, and operators can A/B smaller sizes at 2 m via URL flags. |
| 4. Delegate override + evidence | `31ad568` | `?delegate=cpu` forces CPU, `?delegate=gpu` forces a GPU attempt with fallback, default `auto` probes WebGL2 and rejects software renderers (SwiftShader/llvmpipe) in main thread and worker. Reports requested vs active delegate, GPU error notes, and GL vendor/renderer string. | Makes CPU vs GPU comparable and stops trusting a bare `GPU` creation label. |
| 5. Input smoothing | `831b00c` | Centralised tuning in `src/game/Tuning.ts`; added `OneEuroFilter` in `src/game/Smoothing.ts`. Body steering and hand altitude use One Euro smoothing: base `tau` from the existing smoothing setting (default `.14 s`), `beta .45`, derivative cutoff `1 Hz`. Dead zones, settings defaults, fist hysteresis and existing test-pinned values are unchanged. Overlay 90% readouts now simulate the live One Euro filter. | Input smoothing 90%: **322.4 ms → 133.3 ms** (60 Hz simulated step); rest jitter is still attenuated. Body→lateral velocity cascade **624 ms → 233 ms**; hand→vertical **584 ms → 233 ms**. |
| 6. Flight physics | `6d94f5e` | Lateral velocity tau `.18 → .07 s`; vertical velocity tau `.16 → .07 s`; roll rate `7 → 12 /s`; pitch rate `4 → 10 /s`. Speeds and limits unchanged. | Lateral velocity 90% **414.5 → 161.2 ms**; vertical **368.4 → 161.2 ms**; roll 90% 329 → 192 ms; pitch 90% 576 → 230 ms. |
| 7. Camera response | `2596d6e` | Follow rate `6 → 14 /s`; look rate `8 → 16 /s`; FOV rate `3 → 6 /s`. | Follow 90% **383.8 → 164.5 ms**; look **287.8 → 143.9 ms**; FOV **767.5 → 383.8 ms**; body→camera cascade 90% **864.5 → 333.3 ms**. |

All values above are deterministic calculations/simulations from the live constants, not target-laptop measurements. The actual frame age and latency still depend on the Intel GPU, camera pipeline, branch of `mediapipe` delegate and Firefox worker behaviour; confirm with the overlay on the target machine.

## How to run on the target laptop

1. From the project folder (once): `npm install`
2. Either `npm run build && npm run preview` or `npm run dev`. Open the local URL in Firefox (or Chrome/Edge for comparison).
3. Use `http://localhost:...` or HTTPS so camera access is allowed. Keep hardware acceleration enabled.
4. Turn on the camera, start the race, press **`** (Backquote) or **F3** to show the overlay. Let it run for 10–15 s while moving left/right and raising/lowering a hand, then send back the overlay text (a screenshot is fine) or the JSON below.

### Step-by-step comparisons

- **Step 1 — lite rendering:** compare `BASE/` (normal) with `BASE/?lite=1`. In lite mode check `RENDER ... fps` is close to 30 and `MODE lite ON shadows OFF quality low`. The render cap is 30 fps; `loop` shows the uncapped rAF cadence.
- **Step 2 — hand cadence:** in `?lite=1`, check `CAMERA ... target pose 15 / hand 5 fps` and `INFER fps pose ... hand ...`. In normal mode, both targets match the selected pose rate (e.g. `target pose 15 / hand 15 fps`) so altitude/turbo stay responsive for exhibition use.
- **Step 3 — capture/inference size:** normal mode should show `video 1280×720 ... infer 640×480`, lite mode `video 640×480 ... infer 320×240`; actual video size may differ if the webcam does not support the request. Test reliability at 2 m with `?infer=640x480` (normal) and `?infer=320x240` or `?infer=480x360` (smaller), and report the actual `video` size. In console, `cameraRequested`, `videoSize`, `inferenceInput`, `resolutionMode` show requested vs actual.
- **Step 4 — CPU vs GPU delegate:** run the same URL twice, e.g. `BASE/?lite=1&delegate=cpu` and `BASE/?lite=1&delegate=gpu` (and default `BASE/?lite=1`), then compare `DELEGATES`, `GL PROBE`, `BACKEND NOTES` and the `INFER ms`, `INFER fps`, `FRAME AGE`, `INPUT AGE` lines. A bare active `GPU` is not enough: also report mode, requested delegate, GL renderer string and any fallback note.
- **Smoothing / physics / camera:** on the normal or lite URL, check `SMOOTH 90%`, `PHYSICS 90%`, `CASCADE 90%`, `CAMERA 90%`. These should now show about 133 ms input smoothing, 161 ms physics and 164/144 ms camera follow/look (visible values use live settings/constants). Also report whether steering feels jittery, overshoots, or whether the camera lags/rolls uncomfortably.

### Exact overlay lines to send back

Copy/screenshot the whole overlay while tracking and moving, especially these lines:

```text
CAMERA  <fps> fps  video <w>×<h>  infer <w>×<h>  target pose <n> / hand <m> fps
INFER ms  pose <ms>  hand <ms>
INFER fps  pose <fps>  hand <fps>
FRAME AGE  body <ms> ms  cap <ms>  rx <ms>
FRAME AGE  hand <ms> ms  cap <ms>  rx <ms>
INPUT AGE  <ms> ms  source <body|hand|none>
RENDER  <fps> fps  loop <fps> fps  pixelRatio <n>  cap <30|rAF>
MODE  lite <ON|OFF>  shadows <ON|OFF>  quality <low|medium|high>  tracking <ON|OFF>  worker <yes|no>
DELEGATES  mode <auto|CPU|GPU>  requested pose <...> / hand <...>  active pose <...> / hand <...>
GL PROBE  <worker|main-thread>  available <yes|no>  software <yes|no>  renderer "<...>"  vendor "<...>"
BACKEND NOTES  pose <...>  hand <...>
SMOOTH 90%  body <ms> ms  hand <ms> ms  (One Euro tau <n> / <n> s, β <n> / <n>)
PHYSICS 90%  lateral vel <ms> ms  vertical vel <ms> ms
CASCADE 90%  body→lateral vel <ms> ms  hand→vertical vel <ms> ms
CAMERA 90%  follow <ms> ms  look <ms> ms  steer→camera <ms> ms
```

And paste the console output after ~10 s of movement:

```js
JSON.stringify(window.__SKYRUN__.diagnostics)
```

Useful diagnostics fields for this phase: `renderFps`, `loopFps`, `lite`, `shadows`, `quality`, `cameraFps`, `videoSize`, `cameraRequested`, `inferenceInput`, `resolutionMode`, `poseInference`, `handInference`, `poseFps`, `handFps`, `poseTargetFps`, `handTargetFps`, `poseAge`, `handAge`, `worker`, `delegateMode`, `requestedDelegates`, `delegates`, `backendNotes`, `gpuProbe`, `mainGpuProbe`, `gpuScope`, `steering`, `verticalInput`, `altitude`, `position`, `recovery`.

Also note any console warnings containing `GPU unavailable, falling back to CPU`, `GPU inference failed`, or `Tracking worker unavailable`.

## Remaining known latency sources (not changed in these steps)

- The 33 ms `setInterval` tracking poll still quantises pose scheduling (target 15 fps can land near ~10 fps on the shared worker) and adds up to one poll interval. This is scheduled to be fixed in the exhibition-mode follow-up.
- `GestureRecognizer` is still used for hand altitude/fist turbo instead of the lighter `HandLandmarker`; `numPoses` is still 1 and hand/body locks still have no automatic exhibition takeover.
- Dead zones (7% body, 5% hand), fist-on 200 ms, and the 500 ms body grace remain as test-pinned values.
- Main-thread fallback still blocks rendering; it is only used if workers are unavailable or worker init fails.
