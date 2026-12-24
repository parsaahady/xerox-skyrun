import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { PosePoint } from './Steering';

export class PoseTracker {
  landmarks: PosePoint[] = [];
  ready = false; workerMode = false; latency = 0; lastSeen = 0; error = '';
  private worker: Worker | null = null;
  private detector: PoseLandmarker | null = null;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private busy = false; private lastFrame = 0; private frameTime = 0; private closed = false; private failed = false; private generation = 0; private initCancel: (() => void) | null = null;
  constructor() { this.canvas.width = 640; this.canvas.height = 480; }
  async init() {
    if (this.ready) return;
    const generation = ++this.generation; this.closed = false;
    const wasmPath = new URL('wasm', document.baseURI).href;
    const modelPath = new URL('models/pose_landmarker_lite.task', document.baseURI).href;
    if (!this.failed && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      try { await this.initWorker(wasmPath, modelPath); if (generation !== this.generation || this.closed) return; this.workerMode = true; this.ready = true; this.error = ''; return; }
      catch (e) { if (generation !== this.generation || this.closed) return; this.failed = true; this.worker?.terminate(); this.worker = null; console.warn('Pose worker unavailable; using throttled main thread.', e); }
    }
    if (generation !== this.generation || this.closed) return;
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    if (generation !== this.generation || this.closed) return;
    const files = await FilesetResolver.forVisionTasks(wasmPath);
    if (generation !== this.generation || this.closed) return;
    const detector = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: modelPath, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5, outputSegmentationMasks: false });
    if (generation !== this.generation || this.closed) { detector.close(); return; }
    this.detector = detector; this.workerMode = false; this.ready = true; this.error = '';
  }
  private initWorker(wasmPath: string, modelPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('pose-worker.js', document.baseURI)); this.worker = worker;
      const timer = setTimeout(() => reject(new Error('Pose worker initialization timed out')), 35000);
      this.initCancel = () => { clearTimeout(timer); reject(new Error('Pose initialization cancelled')); };
      worker.onmessage = e => {
        if (e.data.type === 'ready') { clearTimeout(timer); this.initCancel = null; resolve(); }
        else if (e.data.type === 'result') this.accept(e.data.landmarks, e.data.latency, e.data.time);
        else if (e.data.type === 'error') { clearTimeout(timer); this.initCancel = null; this.error = e.data.message; this.busy = false; if (this.ready) { this.failed = true; this.worker?.terminate(); this.worker = null; this.ready = false; void this.init(); } else reject(new Error(e.data.message)); }
      };
      worker.onerror = e => { clearTimeout(timer); this.initCancel = null; reject(new Error(e.message)); };
      worker.postMessage({ type: 'init', wasmPath, modelPath, bundlePath: new URL('wasm/vision_bundle.js', document.baseURI).href });
    });
  }
  private accept(points: PosePoint[], latency: number, timestamp?: number) {
    this.landmarks = points.map(p => ({ ...p, x: 1 - p.x }));
    this.latency = timestamp ? Math.max(latency, performance.now() - timestamp) : latency;
    if (points.length > 24) this.lastSeen = performance.now();
    this.busy = false;
  }
  async update(video: HTMLVideoElement) {
    const now = performance.now();
    if (!this.ready || this.busy || this.closed || video.readyState < 2 || now - this.lastFrame < 66) return;
    this.lastFrame = now;
    // Infer raw pixels so anatomical right wrist remains landmark 16; mirror coordinates for the preview.
    this.ctx.drawImage(video, 0, 0, 640, 480); this.frameTime = Math.max(this.frameTime + 1, now); this.busy = true;
    try {
      if (this.worker) { const bitmap = await createImageBitmap(this.canvas); if (this.closed || !this.worker) { bitmap.close(); this.busy = false; return; } this.worker.postMessage({ type: 'frame', bitmap, timestamp: this.frameTime }, [bitmap]); }
      else if (this.detector) { const start = performance.now(); const result = this.detector.detectForVideo(this.canvas, this.frameTime); this.accept(result.landmarks[0] ?? [], performance.now() - start); result.close(); }
    } catch (e) { this.busy = false; this.error = e instanceof Error ? e.message : String(e); }
  }
  resetTracking() { this.landmarks = []; this.lastSeen = 0; this.busy = false; }
  close() { this.generation++; this.closed = true; this.ready = false; this.failed = false; this.initCancel?.(); this.initCancel = null; this.worker?.terminate(); this.worker = null; this.detector?.close(); this.detector = null; this.resetTracking(); }
}
