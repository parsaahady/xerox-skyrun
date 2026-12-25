/* Classic worker: local MediaPipe WASM loader uses importScripts.
 * Supports role='pose' | 'hand' | 'both' so Pose and Hand run in TRUE PARALLEL on separate workers.
 * Uses lightweight HandLandmarker + 3D/2D geometric fist classifier instead of heavy GestureRecognizer.
 */
let files = null, pose = null, hand = null, api = null, paths = null, preference = 'auto', probe = null, role = 'both';
const delegates = { pose: 'CPU', hand: 'CPU' };
const requested = { pose: 'CPU', hand: 'CPU' };
const notes = { pose: '', hand: '' };
const labels = value => /left/i.test(value) ? 'Left' : /right/i.test(value) ? 'Right' : null;
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const dist = (a, b, use3d) => {
  const dx = a.x - b.x, dy = a.y - b.y;
  if (!use3d) return Math.hypot(dx, dy);
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
};

function classifyHandGesture(landmarks, worldLandmarks) {
  const use3d = !!worldLandmarks && worldLandmarks.length >= 21 && Number.isFinite(worldLandmarks[0] && worldLandmarks[0].z);
  const pts = use3d ? worldLandmarks : landmarks;
  if (!pts || pts.length < 21) return { gesture: 'None', confidence: 0 };
  const wrist = pts[0], middleMcp = pts[9];
  const palmScale = dist(wrist, middleMcp, use3d);
  if (palmScale < 1e-4) return { gesture: 'None', confidence: 0 };
  const palm = {
    x: (wrist.x + pts[5].x + pts[9].x + pts[13].x + pts[17].x) / 5,
    y: (wrist.y + pts[5].y + pts[9].y + pts[13].y + pts[17].y) / 5,
    z: use3d ? ((wrist.z || 0) + (pts[5].z || 0) + (pts[9].z || 0) + (pts[13].z || 0) + (pts[17].z || 0)) / 5 : 0,
  };
  let curled = 0, extended = 0, curlSum = 0;
  for (let f = 0; f < FINGERS.length; f++) {
    const [mcpIdx, pipIdx, tipIdx] = FINGERS[f];
    const mcp = pts[mcpIdx], pip = pts[pipIdx], tip = pts[tipIdx];
    const wristRatio = dist(tip, wrist, use3d) / Math.max(1e-4, dist(pip, wrist, use3d));
    const tipPalm = dist(tip, palm, use3d) / palmScale;
    const v1x = pip.x - mcp.x, v1y = pip.y - mcp.y, v1z = use3d ? (pip.z || 0) - (mcp.z || 0) : 0;
    const v2x = tip.x - pip.x, v2y = tip.y - pip.y, v2z = use3d ? (tip.z || 0) - (pip.z || 0) : 0;
    const l1 = Math.hypot(v1x, v1y, v1z), l2 = Math.hypot(v2x, v2y, v2z);
    const dot = l1 > 1e-4 && l2 > 1e-4 ? (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2) : 0;
    const fingerCurl = clamp01((1.22 - wristRatio) / .42) * .45 + clamp01((1.25 - tipPalm) / .55) * .35 + clamp01((.55 - dot) / 1.1) * .2;
    curlSum += fingerCurl;
    if (fingerCurl >= .58 || (wristRatio < 1.06 && tipPalm < 1.05)) curled++;
    else if (fingerCurl <= .32 && wristRatio > 1.15) extended++;
  }
  const thumbTucked = dist(pts[4], pts[17], use3d) / palmScale < 1.05 || dist(pts[4], pts[5], use3d) / palmScale < .55;
  const avgCurl = curlSum / 4;
  if (curled >= 3 && (avgCurl >= .56 || (curled === 4 && avgCurl >= .48))) {
    const bonus = (curled === 4 ? .12 : 0) + (thumbTucked ? .06 : 0);
    return { gesture: 'Closed_Fist', confidence: clamp01(.55 + (avgCurl - .45) * .95 + bonus) };
  }
  if (extended >= 3 && avgCurl <= .35) {
    return { gesture: 'Open_Palm', confidence: clamp01(.65 + (.35 - avgCurl) * 1.1) };
  }
  return { gesture: 'None', confidence: clamp01(1 - Math.abs(avgCurl - .5) * 2) };
}

const poseOptions = delegate => ({
  baseOptions: { modelAssetPath: paths.posePath, delegate },
  runningMode: 'VIDEO',
  numPoses: paths.numPoses || 1,
  minPoseDetectionConfidence: .45,
  minPosePresenceConfidence: .45,
  minTrackingConfidence: .45,
  outputSegmentationMasks: false,
});

const handOptions = delegate => ({
  baseOptions: { modelAssetPath: paths.handPath, delegate },
  runningMode: 'VIDEO',
  numHands: 2,
  minHandDetectionConfidence: .45,
  minHandPresenceConfidence: .45,
  minTrackingConfidence: .45,
});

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
  } catch (error) {
    return { available: false, vendor: '', renderer: '', software: false, error: errorText(error) };
  }
}

async function create(model, delegate) {
  try {
    const detector = model === 'pose'
      ? await api.PoseLandmarker.createFromOptions(files, poseOptions(delegate))
      : await api.HandLandmarker.createFromOptions(files, handOptions(delegate));
    delegates[model] = delegate;
    return detector;
  } catch (error) {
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
  if (/intel.*(uhd|hd)\s+graphics/i.test(`${probe.vendor} ${probe.renderer}`)) {
    notes.pose = notes.hand = `auto: iGPU offload to XNNPACK CPU (${probe.renderer || probe.vendor})`;
    return 'CPU';
  }
  return 'GPU';
}

function backend() { return { role, delegates: { ...delegates }, requested: { ...requested }, notes: { ...notes }, gpu: probe }; }

function handData(result) {
  const list = result.landmarks || [];
  const worlds = result.worldLandmarks || [];
  const handedness = result.handedness || result.handednesses || [];
  return list.map((landmarks, i) => {
    const category = handedness[i] && handedness[i][0];
    const classified = classifyHandGesture(landmarks, worlds[i]);
    return {
      landmarks,
      handedness: labels(category ? category.categoryName : '') || 'Right',
      confidence: category ? category.score : 0,
      gesture: classified.gesture,
      gestureConfidence: classified.confidence,
    };
  });
}

self.onmessage = async event => {
  const data = event.data;
  try {
    if (data.type === 'init') {
      paths = data;
      role = data.role || 'both';
      preference = data.delegate ?? (data.gpu ? 'auto' : 'CPU');
      self.exports = {};
      importScripts(data.bundlePath);
      api = self.exports;
      files = await api.FilesetResolver.forVisionTasks(data.wasmPath);
      probe = probeGpu();
      const delegate = choosePolicy();
      requested.pose = delegate;
      requested.hand = delegate;
      if (role === 'pose' || role === 'both') pose = await create('pose', delegate);
      if (role === 'hand' || role === 'both') hand = await create('hand', delegate);
      self.postMessage({ type: 'ready', ...backend() });
    } else if (data.type === 'frame') {
      const start = performance.now(), model = data.model;
      let result;
      try {
        result = model === 'pose'
          ? pose?.detectForVideo(data.bitmap, data.timestamp)
          : hand?.detectForVideo(data.bitmap, data.timestamp);
      } catch (error) {
        if (delegates[model] !== 'GPU') throw error;
        console.warn(`${model}: GPU inference failed, falling back to CPU.`, error);
        notes[model] = `runtime GPU error: ${errorText(error).slice(0, 120)}`;
        if (model === 'pose') { pose?.close(); pose = null; pose = await create('pose', 'CPU'); }
        else { hand?.close(); hand = null; hand = await create('hand', 'CPU'); }
        result = model === 'pose'
          ? pose.detectForVideo(data.bitmap, data.timestamp)
          : hand.detectForVideo(data.bitmap, data.timestamp);
      }
      data.bitmap.close();
      const extra = backend();
      if (model === 'pose') {
        const poses = result?.landmarks ?? [];
        self.postMessage({ type: 'result', model, landmarks: poses[0] ?? [], poses, latency: performance.now() - start, time: data.timestamp, ...extra });
        result?.close?.();
      } else {
        self.postMessage({ type: 'result', model, hands: result ? handData(result) : [], latency: performance.now() - start, time: data.timestamp, ...extra });
      }
    } else if (data.type === 'close') {
      pose?.close?.();
      hand?.close?.();
      self.close();
    }
  } catch (error) {
    data.bitmap?.close?.();
    self.postMessage({ type: 'error', model: data.model || (role === 'hand' ? 'hand' : 'pose'), message: error instanceof Error ? error.message : String(error) });
  }
};
