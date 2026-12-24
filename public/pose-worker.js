/* Classic worker: MediaPipe's WASM loader uses importScripts. */
let detector = null;
self.onmessage = async event => {
  const data = event.data;
  try {
    if (data.type === 'init') {
      self.exports = {};
      importScripts(data.bundlePath);
      const { FilesetResolver, PoseLandmarker } = self.exports;
      const files = await FilesetResolver.forVisionTasks(data.wasmPath);
      detector = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: data.modelPath, delegate: 'CPU' },
        runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: .5,
        minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false
      });
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'frame' && detector) {
      const start = performance.now();
      const result = detector.detectForVideo(data.bitmap, data.timestamp);
      data.bitmap.close();
      self.postMessage({ type: 'result', landmarks: result.landmarks[0] ?? [], latency: performance.now() - start, time: data.timestamp });
      result.close();
    } else if (data.type === 'close') { detector?.close(); self.close(); }
  } catch (error) { data.bitmap?.close(); self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }); }
};
