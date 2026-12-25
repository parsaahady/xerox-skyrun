# Assets and privacy

All runtime assets are local. No footage or landmarks are stored or uploaded; there are no runtime CDN/model requests.

## MediaPipe

- Pose Landmarker Lite: `public/models/pose_landmarker_lite.task`, 5,777,746 bytes.
  - Official source: https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
  - SHA-256: `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`.
- GestureRecognizer: `public/models/gesture_recognizer.task`, 8,373,440 bytes.
  - Official source: https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task
  - SHA-256: `97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482`.
- Runtime/WASM: `public/wasm/`, copied by `scripts/copy-wasm.mjs` from `@mediapipe/tasks-vision` 0.10.21. SIMD and no-SIMD builds are retained.
- License: `public/assets/LICENSE-mediapipe.txt` (Apache 2.0).

## Environment and drone

The existing procedural valley, terrain, river/waterfall, forest, village, mountains, birds and drone are retained. They are generated from Three.js geometry and lightweight shaders; no external 3D assets or textures are downloaded. Decorative landing pads remain and have no collision.

## Fonts and icons

- Space Grotesk and Barlow Condensed are bundled in `src/assets/` and `public/assets/` with their OFL licenses.
- Icons are inline SVG in `src/ui/icons.ts` and `public/assets/icon.svg`.

## Screenshots

`docs/preview.png` and `docs/race.png` are UI captures from headless Chromium. They demonstrate layout/HUD, not physical webcam recognition or RTX performance.
