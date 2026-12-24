# Assets and privacy

All runtime assets are bundled locally. No footage or landmarks are stored or uploaded.

## MediaPipe

- Official Pose Landmarker Lite model: `public/models/pose_landmarker_lite.task` (5,777,746 bytes).
- Source: https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
- SHA-256: `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`.
- Runtime and WASM: `public/wasm/`, copied by `scripts/copy-wasm.mjs` from the installed `@mediapipe/tasks-vision` package. SIMD and no-SIMD builds are retained.
- License: `public/assets/LICENSE-mediapipe.txt` (Apache 2.0).

## Environment and drone

The existing procedural valley, terrain, river/waterfall, forest, village, mountains, birds and drone are retained. They are generated from Three.js geometry and lightweight shaders; no external 3D assets or textures are downloaded.

## Fonts and icons

- Space Grotesk and Barlow Condensed are bundled in `src/assets/` and `public/assets/` with their OFL licenses.
- Icons are inline SVG in `src/ui/icons.ts` and `public/assets/icon.svg`.

## Removed assets

The obsolete Hand Landmarker model and classic hand worker were removed. The old landing/free-flight gameplay code and UI were removed; decorative landing pads remain part of the existing environment and have no collision.
