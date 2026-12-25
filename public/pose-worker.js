/* Classic worker: local MediaPipe WASM loader uses importScripts. One shared camera; independent model scheduling. */
let files = null, pose = null, hand = null, api = null, paths = null, preference = 'auto', probe = null;
const delegates = { pose: 'CPU', hand: 'CPU' };
const requested = { pose: 'CPU', hand: 'CPU' };
const notes = { pose: '', hand: '' };
const labels = value => /left/i.test(value) ? 'Left' : /right/i.test(value) ? 'Right' : null;
const poseOptions = delegate => ({ baseOptions: { modelAssetPath: paths.posePath, delegate }, runningMode: 'VIDEO', numPoses: paths.numPoses || 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false });
const handOptions = delegate => ({ baseOptions: { modelAssetPath: paths.handPath, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 });
const errorText = error => error instanceof Error ? error.message : String(error);
function probeGpu() {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return { available: false, vendor: '', renderer: '', software: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR) || '');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available: true, vendor, renderer, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(`${vendor} ${renderer}`) };
  } catch (error) { return { available: false, vendor: '', renderer: '', software: false, error: errorText(error) }; }
}
async function create(model, delegate) {
  try { const detector = model === 'pose' ? await api.PoseLandmarker.createFromOptions(files, poseOptions(delegate)) : await api.GestureRecognizer.createFromOptions(files, handOptions(delegate)); delegates[model] = delegate; return detector; }
  catch (error) {
    if (delegate !== 'GPU') throw error;
    console.warn(`${model}: GPU unavailable, falling back to CPU.`, error);
    notes[model] = `GPU failed: ${errorText(error).slice(0, 120)}`;
    return create(model, 'CPU');
  }
}
function choosePolicy() {
  if (preference === 'CPU') return 'CPU';
  if (preference === 'GPU') return 'GPU';
  if (!probe.available) { notes.pose = notes.hand = 'auto: WebGL2 unavailable in worker'; return 'CPU'; }
  if (probe.software) { notes.pose = notes.hand = `auto: software GL (${probe.renderer || probe.vendor || 'unknown'})`; return 'CPU'; }
  return 'GPU';
}
function backend() { return { delegates: { ...delegates }, requested: { ...requested }, notes: { ...notes }, gpu: probe }; }
function handData(result) {
  return result.landmarks.map((landmarks, i) => { const category = result.handedness[i]?.[0], gesture = result.gestures[i]?.[0]; return { landmarks, handedness: labels(category?.categoryName ?? '') ?? 'Right', confidence: category?.score ?? 0, gesture: gesture?.categoryName ?? 'None', gestureConfidence: gesture?.score ?? 0 }; });
}
self.onmessage = async event => {
  const data = event.data;
  try {
    if (data.type === 'init') {
      paths = data; preference = data.delegate ?? (data.gpu ? 'auto' : 'CPU'); self.exports = {}; importScripts(data.bundlePath); api = self.exports; files = await api.FilesetResolver.forVisionTasks(data.wasmPath);
      probe = probeGpu();
      const delegate = choosePolicy(); requested.pose = delegate; requested.hand = delegate;
      pose = await create('pose', delegate); hand = await create('hand', delegate); self.postMessage({ type: 'ready', ...backend() });
    } else if (data.type === 'frame') {
      const start = performance.now(), model = data.model;
      let result;
      try { result = model === 'pose' ? pose?.detectForVideo(data.bitmap, data.timestamp) : hand?.recognizeForVideo(data.bitmap, data.timestamp); }
      catch (error) {
        if (delegates[model] !== 'GPU') throw error;
        console.warn(`${model}: GPU inference failed, falling back to CPU.`, error);
        notes[model] = `runtime GPU error: ${errorText(error).slice(0, 120)}`;
        if (model === 'pose') { pose?.close(); pose = null; pose = await create('pose', 'CPU'); } else { hand?.close(); hand = null; hand = await create('hand', 'CPU'); }
        result = model === 'pose' ? pose.detectForVideo(data.bitmap, data.timestamp) : hand.recognizeForVideo(data.bitmap, data.timestamp);
      }
      data.bitmap.close();
      const extra = backend();
      if (model === 'pose') { const poses = result?.landmarks ?? []; self.postMessage({ type: 'result', model, landmarks: poses[0] ?? [], poses, latency: performance.now() - start, time: data.timestamp, ...extra }); result?.close(); }
      else self.postMessage({ type: 'result', model, hands: result ? handData(result) : [], latency: performance.now() - start, time: data.timestamp, ...extra });
    } else if (data.type === 'close') { pose?.close(); hand?.close(); self.close(); }
  } catch (error) { data.bitmap?.close(); self.postMessage({ type: 'error', model: data.model, message: error instanceof Error ? error.message : String(error) }); }
};
