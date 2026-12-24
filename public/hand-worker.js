/* Classic worker: MediaPipe's WASM loader uses importScripts in workers. */
let detector = null;
self.onmessage = async (event) => {
  const data = event.data;
  try {
    if (data.type === 'init') {
      self.exports = {};
      importScripts(data.bundlePath);
      const { FilesetResolver, HandLandmarker } = self.exports;
      const files = await FilesetResolver.forVisionTasks(data.wasmPath);
      detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: data.modelPath, delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .55,
        minHandPresenceConfidence: .55, minTrackingConfidence: .5
      });
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame' && detector) {
      const start = performance.now();
      const result = detector.detectForVideo(data.bitmap, data.timestamp);
      data.bitmap.close();
      self.postMessage({ type: 'result', landmarks: result.landmarks, handedness: result.handedness, latency: performance.now() - start, time: data.timestamp });
    } else if (data.type === 'close') { detector?.close(); self.close(); }
  } catch (error) { data.bitmap?.close(); self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }); }
};
