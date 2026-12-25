import type { GestureRecognizer, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { HandData, HandLabel, PosePoint } from './TrackingTypes';
import type { DelegatePreference } from '../game/LaunchOptions';
import { chooseDelegate, failureNote, isSoftwareRenderer } from './Delegate';
import type { Delegate, GpuProbe, Model } from './Delegate';

/** Hand inference is only needed for altitude and fist turbo; body pose drives steering. */
export const HAND_TARGET_FPS = 5;
/** Shared inference input size. A 4:3 frame matches the 640×480 camera capture without letterboxing. */
export const POSE_INPUT_WIDTH = 320;
export const POSE_INPUT_HEIGHT = 240;
interface Result {
  type: string; model: Model; landmarks?: PosePoint[]; hands?: HandData[]; latency?: number; time?: number;
  delegates?: Record<Model, Delegate>; requested?: Record<Model, Delegate>; notes?: Record<Model, string>; gpu?: GpuProbe; message?: string;
}
const labels = (value: string): HandLabel | null => /left/i.test(value) ? 'Left' : /right/i.test(value) ? 'Right' : null;

function probeGpu(): GpuProbe {
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) return { available: false, vendor: '', renderer: '', software: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR) ?? '');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available: true, vendor, renderer, software: isSoftwareRenderer(vendor, renderer) };
  } catch { return { available: false, vendor: '', renderer: '', software: false }; }
}

export class PoseTracker {
  landmarks: PosePoint[] = []; hands: HandData[] = [];
  ready = false; workerMode = false; latency = 0; handLatency = 0; lastSeen = 0; handLastSeen = 0; poseFps = 0; handFps = 0; error = '';
  delegates: Record<Model, Delegate> = { pose: 'CPU', hand: 'CPU' };
  requestedDelegates: Record<Model, Delegate> = { pose: 'CPU', hand: 'CPU' };
  backendNotes: Record<Model, string> = { pose: '', hand: '' };
  readonly gpu: { main: GpuProbe; worker: GpuProbe | null } = { main: { available: false, vendor: '', renderer: '', software: false }, worker: null };
  poseInference = 0; handInference = 0; poseCapturedAt = 0; handCapturedAt = 0; poseReceivedAt = 0; handReceivedAt = 0;
  private worker: Worker | null = null; private pose: PoseLandmarker | null = null; private hand: GestureRecognizer | null = null;
  private canvas = document.createElement('canvas'); private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private busy = { pose: false, hand: false }; private lastFrame = { pose: 0, hand: 0 }; private frameTime = 0; private closed = false; private failed = false; private generation = 0; private initCancel: (() => void) | null = null; private fpsTimes: Record<Model, number[]> = { pose: [], hand: [] }; private wasmPath = ''; private posePath = ''; private handPath = ''; private files: Awaited<ReturnType<typeof import('@mediapipe/tasks-vision')['FilesetResolver']['forVisionTasks']>> | null = null;
  constructor(readonly delegatePreference: DelegatePreference = 'auto') { this.canvas.width = POSE_INPUT_WIDTH; this.canvas.height = POSE_INPUT_HEIGHT; }
  async init() {
    if (this.ready) return;
    const generation = ++this.generation; this.closed = false;
    this.wasmPath = new URL('wasm', document.baseURI).href; this.posePath = new URL('models/pose_landmarker_lite.task', document.baseURI).href; this.handPath = new URL('models/gesture_recognizer.task', document.baseURI).href;
    this.gpu.main = probeGpu(); this.gpu.worker = null;
    if (!this.failed && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      try { await this.initWorker(); if (generation !== this.generation || this.closed) return; this.workerMode = true; this.ready = true; this.error = ''; return; }
      catch (e) { if (generation !== this.generation || this.closed) return; this.failed = true; this.worker?.terminate(); this.worker = null; this.gpu.worker = null; this.workerMode = false; console.warn('Tracking worker unavailable; using throttled main thread.', e); }
    }
    if (generation !== this.generation || this.closed) return;
    const { FilesetResolver, PoseLandmarker, GestureRecognizer } = await import('@mediapipe/tasks-vision');
    if (generation !== this.generation || this.closed) return;
    const files = await FilesetResolver.forVisionTasks(this.wasmPath); this.files = files;
    if (generation !== this.generation || this.closed) return;
    const choice = chooseDelegate(this.delegatePreference, this.gpu.main);
    this.requestedDelegates = { pose: choice.requested, hand: choice.requested };
    this.backendNotes = { pose: choice.note, hand: choice.note };
    const poseOptions = (delegate: Delegate) => ({ baseOptions: { modelAssetPath: this.posePath, delegate }, runningMode: 'VIDEO' as const, numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false });
    const handOptions = (delegate: Delegate) => ({ baseOptions: { modelAssetPath: this.handPath, delegate }, runningMode: 'VIDEO' as const, numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 });
    try { this.pose = await PoseLandmarker.createFromOptions(files, poseOptions(choice.requested)); this.delegates.pose = choice.requested; }
    catch (e) { if (choice.requested !== 'GPU') throw e; this.backendNotes.pose = failureNote('GPU create failed', e); this.pose = await PoseLandmarker.createFromOptions(files, poseOptions('CPU')); this.delegates.pose = 'CPU'; }
    if (generation !== this.generation || this.closed) { this.pose.close(); return; }
    try { this.hand = await GestureRecognizer.createFromOptions(files, handOptions(choice.requested)); this.delegates.hand = choice.requested; }
    catch (e) { if (choice.requested !== 'GPU') throw e; this.backendNotes.hand = failureNote('GPU create failed', e); this.hand = await GestureRecognizer.createFromOptions(files, handOptions('CPU')); this.delegates.hand = 'CPU'; }
    if (generation !== this.generation || this.closed) { this.hand.close(); return; }
    this.workerMode = false; this.ready = true; this.error = '';
  }
  private applyBackend(data: Pick<Result, 'delegates' | 'requested' | 'notes' | 'gpu'>) {
    if (data.delegates) this.delegates = data.delegates;
    if (data.requested) this.requestedDelegates = data.requested;
    if (data.notes) this.backendNotes = data.notes;
    if (data.gpu) this.gpu.worker = data.gpu;
  }
  private initWorker(): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('pose-worker.js', document.baseURI)); this.worker = worker;
      const timer = setTimeout(() => reject(new Error('Tracking worker initialization timed out')), 45000);
      this.initCancel = () => { clearTimeout(timer); reject(new Error('Tracking initialization cancelled')); };
      worker.onmessage = (e: MessageEvent<Result>) => {
        const data = e.data;
        if (data.type === 'ready') { clearTimeout(timer); this.initCancel = null; this.applyBackend(data); resolve(); }
        else if (data.type === 'result') { this.applyBackend(data); if (data.model === 'pose') this.acceptPose(data.landmarks ?? [], data.latency ?? 0, data.time); else this.acceptHand(data.hands ?? [], data.latency ?? 0, data.time); }
        else if (data.type === 'error') { clearTimeout(timer); this.initCancel = null; this.error = data.message ?? 'Tracking failed'; this.busy[data.model ?? 'pose'] = false; if (this.ready) { this.failed = true; this.worker?.terminate(); this.worker = null; this.gpu.worker = null; this.ready = false; this.workerMode = false; void this.init().catch(error => { this.error = String(error); }); } else reject(new Error(data.message)); }
      };
      worker.onerror = e => { clearTimeout(timer); this.initCancel = null; reject(new Error(e.message)); };
      worker.postMessage({ type: 'init', wasmPath: this.wasmPath, posePath: this.posePath, handPath: this.handPath, bundlePath: new URL('wasm/vision_bundle.js', document.baseURI).href, delegate: this.delegatePreference });
    });
  }
  private acceptPose(points: PosePoint[], latency: number, timestamp?: number, capturedAt?: number) { const now = performance.now(); this.landmarks = points; this.poseInference = latency; this.poseCapturedAt = capturedAt ?? timestamp ?? now; this.poseReceivedAt = now; this.latency = timestamp ? Math.max(latency, now - timestamp) : latency; if (points.length > 24) this.lastSeen = now; this.busy.pose = false; this.recordFps('pose'); }
  private acceptHand(hands: HandData[], latency: number, timestamp?: number, capturedAt?: number) { const now = performance.now(); this.hands = hands; this.handInference = latency; this.handCapturedAt = capturedAt ?? timestamp ?? now; this.handReceivedAt = now; this.handLatency = timestamp ? Math.max(latency, now - timestamp) : latency; this.handLastSeen = hands.length ? now : 0; this.busy.hand = false; this.recordFps('hand'); }
  private recordFps(model: Model) { const now = performance.now(), list = this.fpsTimes[model]; list.push(now); while (list.length > 1 && now - list[0] > 1500) list.shift(); const value = list.length > 1 ? (list.length - 1) * 1000 / (now - list[0]) : 0; if (model === 'pose') this.poseFps = value; else this.handFps = value; }
  private drawFrame(video: HTMLVideoElement) {
    const w = video.videoWidth || 640, h = video.videoHeight || 480, ratio = Math.min(POSE_INPUT_WIDTH / w, POSE_INPUT_HEIGHT / h), dw = w * ratio, dh = h * ratio;
    this.ctx.save(); this.ctx.fillStyle = '#07141e'; this.ctx.fillRect(0, 0, POSE_INPUT_WIDTH, POSE_INPUT_HEIGHT); this.ctx.translate(POSE_INPUT_WIDTH, 0); this.ctx.scale(-1, 1); this.ctx.drawImage(video, (POSE_INPUT_WIDTH - dw) / 2, (POSE_INPUT_HEIGHT - dh) / 2, dw, dh); this.ctx.restore();
  }
  async update(video: HTMLVideoElement, fps = 15) {
    const now = performance.now(), poseInterval = 1000 / Math.max(12, Math.min(15, fps)), handInterval = 1000 / HAND_TARGET_FPS;
    if (!this.ready || this.closed || video.readyState < 2) return;
    if (this.lastFrame.pose === 0 && this.lastFrame.hand === 0) this.lastFrame.hand = now - handInterval / 2;
    const models: Model[] = [];
    if (!this.busy.pose && now - this.lastFrame.pose >= poseInterval) models.push('pose');
    if (!this.busy.hand && now - this.lastFrame.hand >= handInterval) models.push('hand');
    if (!models.length) return;
    this.drawFrame(video); this.frameTime = Math.max(this.frameTime + 1, now);
    for (const model of models) {
      const interval = model === 'pose' ? poseInterval : handInterval, elapsed = now - this.lastFrame[model];
      this.lastFrame[model] = this.lastFrame[model] > 0 ? now - (elapsed % interval) : now;
      this.busy[model] = true;
    }
    for (const model of models) {
      try {
        if (this.worker) { const bitmap = await createImageBitmap(this.canvas); if (this.closed || !this.worker) { bitmap.close(); this.busy[model] = false; return; } this.worker.postMessage({ type: 'frame', model, bitmap, timestamp: this.frameTime }, [bitmap]); }
        else if (model === 'pose' && this.pose) { const start = performance.now(); const result = this.pose.detectForVideo(this.canvas, this.frameTime); this.acceptPose(result.landmarks[0] ?? [], performance.now() - start, undefined, this.frameTime); result.close(); }
        else if (model === 'hand' && this.hand) { const start = performance.now(); const result = this.hand.recognizeForVideo(this.canvas, this.frameTime); const hands = result.landmarks.map((points, i) => { const category = result.handedness[i]?.[0], gesture = result.gestures[i]?.[0]; return { landmarks: points, handedness: labels(category?.categoryName ?? '') ?? 'Right', confidence: category?.score ?? 0, gesture: gesture?.categoryName ?? 'None', gestureConfidence: gesture?.score ?? 0 }; }); this.acceptHand(hands, performance.now() - start, undefined, this.frameTime); }
      } catch (e) { this.busy[model] = false; const message = e instanceof Error ? e.message : String(e); this.error = message; if (!this.worker && this.delegates[model] === 'GPU') await this.fallbackModel(model, message); }
    }
  }
  private async fallbackModel(model: Model, reason: string) {
    if (!this.files) return;
    const { PoseLandmarker, GestureRecognizer } = await import('@mediapipe/tasks-vision');
    const files = this.files;
    this.backendNotes[model] = failureNote('runtime GPU error', reason);
    try {
      if (model === 'pose') { this.pose?.close(); this.pose = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: this.posePath, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false }); }
      else { this.hand?.close(); this.hand = await GestureRecognizer.createFromOptions(files, { baseOptions: { modelAssetPath: this.handPath, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 }); }
      this.delegates[model] = 'CPU'; this.error = ''; this.lastFrame[model] = 0;
    } catch (error) { this.error = error instanceof Error ? error.message : String(error); }
  }
  resetTracking() { this.landmarks = []; this.hands = []; this.lastSeen = 0; this.handLastSeen = 0; this.busy = { pose: false, hand: false }; this.lastFrame = { pose: 0, hand: 0 }; this.fpsTimes = { pose: [], hand: [] }; this.poseInference = 0; this.handInference = 0; this.poseCapturedAt = 0; this.handCapturedAt = 0; this.poseReceivedAt = 0; this.handReceivedAt = 0; }
  close() { this.generation++; this.closed = true; this.ready = false; this.failed = false; this.workerMode = false; this.initCancel?.(); this.initCancel = null; this.worker?.terminate(); this.worker = null; this.gpu.worker = null; this.pose?.close(); this.pose = null; this.hand?.close(); this.hand = null; this.files = null; this.resetTracking(); }
}
