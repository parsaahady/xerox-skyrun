/* Classic worker: local MediaPipe WASM loader uses importScripts. One shared camera; independent model scheduling. */
let files = null, pose = null, hand = null, api = null, paths = null, preferred = 'CPU';
const delegates = { pose: 'CPU', hand: 'CPU' };
const labels = value => /left/i.test(value) ? 'Left' : /right/i.test(value) ? 'Right' : null;
const poseOptions = delegate => ({ baseOptions: { modelAssetPath: paths.posePath, delegate }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false });
const handOptions = delegate => ({ baseOptions: { modelAssetPath: paths.handPath, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 });
async function create(model, delegate) {
  try { const detector = model === 'pose' ? await api.PoseLandmarker.createFromOptions(files, poseOptions(delegate)) : await api.GestureRecognizer.createFromOptions(files, handOptions(delegate)); delegates[model] = delegate; return detector; }
  catch (error) { if (delegate !== 'GPU') throw error; console.warn(`${model}: GPU unavailable, falling back to CPU.`, error); return create(model, 'CPU'); }
}
function handData(result) {
  return result.landmarks.map((landmarks, i) => { const category = result.handedness[i]?.[0], gesture = result.gestures[i]?.[0]; return { landmarks, handedness: labels(category?.categoryName ?? '') ?? 'Right', confidence: category?.score ?? 0, gesture: gesture?.categoryName ?? 'None', gestureConfidence: gesture?.score ?? 0 }; });
}
self.onmessage = async event => {
  const data = event.data;
  try {
    if (data.type === 'init') {
      paths = data; preferred = data.gpu ? 'GPU' : 'CPU'; self.exports = {}; importScripts(data.bundlePath); api = self.exports; files = await api.FilesetResolver.forVisionTasks(data.wasmPath);
      pose = await create('pose', preferred); hand = await create('hand', preferred); self.postMessage({ type: 'ready', delegates });
    } else if (data.type === 'frame') {
      const start = performance.now(), model = data.model;
      let result;
      try { result = model === 'pose' ? pose?.detectForVideo(data.bitmap, data.timestamp) : hand?.recognizeForVideo(data.bitmap, data.timestamp); }
      catch (error) { if (delegates[model] !== 'GPU') throw error; if (model === 'pose') { pose?.close(); pose = await create('pose', 'CPU'); } else { hand?.close(); hand = await create('hand', 'CPU'); } result = model === 'pose' ? pose.detectForVideo(data.bitmap, data.timestamp) : hand.recognizeForVideo(data.bitmap, data.timestamp); }
      data.bitmap.close();
      if (model === 'pose') { self.postMessage({ type: 'result', model, landmarks: result?.landmarks[0] ?? [], latency: performance.now() - start, time: data.timestamp, delegates }); result?.close(); }
      else self.postMessage({ type: 'result', model, hands: result ? handData(result) : [], latency: performance.now() - start, time: data.timestamp, delegates });
    } else if (data.type === 'close') { pose?.close(); hand?.close(); self.close(); }
  } catch (error) { data.bitmap?.close(); self.postMessage({ type: 'error', model: data.model, message: error instanceof Error ? error.message : String(error) }); }
};
