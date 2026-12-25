import type { HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { HandData, HandLabel, PosePoint } from './TrackingTypes';
import type { DelegatePreference, Resolution } from '../game/LaunchOptions';
import { INFER_NORMAL } from '../game/LaunchOptions';
import { chooseDelegate, failureNote, isSoftwareRenderer } from './Delegate';
import type { Delegate, GpuProbe, Model } from './Delegate';
import { DEFAULT_TRACKING_FPS, TUNING, clampPoseFps, handTargetFps } from '../game/Tuning';
import { carryPhase, modelDue } from './TrackingSchedule';
import { classifyHandGesture } from './GestureDetector';

interface Result {
  type: string;
  role?: Model | 'both';
  model: Model;
  landmarks?: PosePoint[];
  poses?: PosePoint[][];
  hands?: HandData[];
  latency?: number;
  time?: number;
  delegates?: Record<Model, Delegate>;
  requested?: Record<Model, Delegate>;
  notes?: Record<Model, string>;
  gpu?: GpuProbe;
  message?: string;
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
  } catch {
    return { available: false, vendor: '', renderer: '', software: false };
  }
}

export class PoseTracker {
  landmarks: PosePoint[] = [];
  poses: PosePoint[][] = [];
  hands: HandData[] = [];
  ready = false;
  workerMode = false;
  latency = 0;
  handLatency = 0;
  lastSeen = 0;
  handLastSeen = 0;
  poseFps = 0;
  handFps = 0;
  error = '';
  poseVersion = 0;
  handVersion = 0;
  delegates: Record<Model, Delegate> = { pose: 'CPU', hand: 'CPU' };
  requestedDelegates: Record<Model, Delegate> = { pose: 'CPU', hand: 'CPU' };
  backendNotes: Record<Model, string> = { pose: '', hand: '' };
  readonly gpu: { main: GpuProbe; worker: GpuProbe | null } = {
    main: { available: false, vendor: '', renderer: '', software: false },
    worker: null,
  };
  poseInference = 0;
  handInference = 0;
  poseCapturedAt = 0;
  handCapturedAt = 0;
  poseReceivedAt = 0;
  handReceivedAt = 0;

  private workers: Record<Model, Worker | null> = { pose: null, hand: null };
  private pose: PoseLandmarker | null = null;
  private hand: HandLandmarker | null = null;
  // Hardware-accelerated 2D canvas (NO willReadFrequently!) avoids forced GPU->CPU readbacks.
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private busy = { pose: false, hand: false };
  private lastFrame = { pose: 0, hand: 0 };
  private lastVideoFrameSent = { pose: -1, hand: -1 };
  private frameTime = { pose: 0, hand: 0 };
  private closed = false;
  private failed = false;
  private generation = 0;
  private initCancels: (() => void)[] = [];
  private fpsTimes: Record<Model, number[]> = { pose: [], hand: [] };
  private wasmPath = '';
  private posePath = '';
  private handPath = '';
  private files: Awaited<ReturnType<typeof import('@mediapipe/tasks-vision')['FilesetResolver']['forVisionTasks']>> | null = null;
  readonly numPoses: number;

  constructor(
    readonly delegatePreference: DelegatePreference = 'auto',
    readonly lite = false,
    readonly infer: Resolution = INFER_NORMAL,
    maxPoses = TUNING.playerLock.maxPoses,
  ) {
    this.numPoses = lite ? 1 : Math.max(1, Math.min(3, maxPoses));
    this.canvas.width = infer.width;
    this.canvas.height = infer.height;
  }

  async init() {
    if (this.ready) return;
    const generation = ++this.generation;
    this.closed = false;
    this.wasmPath = new URL('wasm', document.baseURI).href;
    this.posePath = new URL('models/pose_landmarker_lite.task', document.baseURI).href;
    this.handPath = new URL('models/hand_landmarker.task', document.baseURI).href;
    this.gpu.main = probeGpu();
    this.gpu.worker = null;

    if (!this.failed && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      try {
        // Initialize Pose and Hand workers concurrently in true parallel!
        await Promise.all([this.initWorker('pose'), this.initWorker('hand')]);
        if (generation !== this.generation || this.closed) return;
        this.workerMode = true;
        this.ready = true;
        this.error = '';
        return;
      } catch (e) {
        if (generation !== this.generation || this.closed) return;
        this.failed = true;
        this.terminateWorkers();
        this.gpu.worker = null;
        this.workerMode = false;
        console.warn('Tracking workers unavailable; using throttled main thread.', e);
      }
    }

    if (generation !== this.generation || this.closed) return;
    const { FilesetResolver, PoseLandmarker, HandLandmarker } = await import('@mediapipe/tasks-vision');
    if (generation !== this.generation || this.closed) return;
    const files = await FilesetResolver.forVisionTasks(this.wasmPath);
    this.files = files;
    if (generation !== this.generation || this.closed) return;

    const choice = chooseDelegate(this.delegatePreference, this.gpu.main);
    this.requestedDelegates = { pose: choice.requested, hand: choice.requested };
    this.backendNotes = { pose: choice.note, hand: choice.note };

    const poseOptions = (delegate: Delegate) => ({
      baseOptions: { modelAssetPath: this.posePath, delegate },
      runningMode: 'VIDEO' as const,
      numPoses: this.numPoses,
      minPoseDetectionConfidence: .45,
      minPosePresenceConfidence: .45,
      minTrackingConfidence: .45,
      outputSegmentationMasks: false,
    });
    const handOptions = (delegate: Delegate) => ({
      baseOptions: { modelAssetPath: this.handPath, delegate },
      runningMode: 'VIDEO' as const,
      numHands: 2,
      minHandDetectionConfidence: .45,
      minHandPresenceConfidence: .45,
      minTrackingConfidence: .45,
    });

    try {
      this.pose = await PoseLandmarker.createFromOptions(files, poseOptions(choice.requested));
      this.delegates.pose = choice.requested;
    } catch (e) {
      if (choice.requested !== 'GPU') throw e;
      this.backendNotes.pose = failureNote('GPU create failed', e);
      this.pose = await PoseLandmarker.createFromOptions(files, poseOptions('CPU'));
      this.delegates.pose = 'CPU';
    }
    if (generation !== this.generation || this.closed) { this.pose.close(); return; }

    try {
      this.hand = await HandLandmarker.createFromOptions(files, handOptions(choice.requested));
      this.delegates.hand = choice.requested;
    } catch (e) {
      if (choice.requested !== 'GPU') throw e;
      this.backendNotes.hand = failureNote('GPU create failed', e);
      this.hand = await HandLandmarker.createFromOptions(files, handOptions('CPU'));
      this.delegates.hand = 'CPU';
    }
    if (generation !== this.generation || this.closed) { this.hand.close(); return; }

    this.workerMode = false;
    this.ready = true;
    this.error = '';
  }

  private applyBackend(model: Model, data: Pick<Result, 'delegates' | 'requested' | 'notes' | 'gpu'>) {
    if (data.delegates) this.delegates[model] = data.delegates[model];
    if (data.requested) this.requestedDelegates[model] = data.requested[model];
    if (data.notes) this.backendNotes[model] = data.notes[model];
    if (data.gpu) this.gpu.worker = data.gpu;
  }

  private terminateWorkers() {
    this.workers.pose?.terminate();
    this.workers.hand?.terminate();
    this.workers.pose = null;
    this.workers.hand = null;
  }

  private initWorker(model: Model): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('pose-worker.js', document.baseURI));
      this.workers[model] = worker;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error(`${model} worker initialization timed out`)); }
      }, 45000);
      const cancel = () => {
        clearTimeout(timer);
        if (!settled) { settled = true; reject(new Error('Tracking initialization cancelled')); }
      };
      this.initCancels.push(cancel);

      worker.onmessage = (e: MessageEvent<Result>) => {
        const data = e.data;
        if (data.type === 'ready') {
          clearTimeout(timer);
          this.applyBackend(model, data);
          if (!settled) { settled = true; resolve(); }
        } else if (data.type === 'result') {
          this.applyBackend(model, data);
          if (model === 'pose') this.acceptPose(data.landmarks ?? [], data.latency ?? 0, data.time, undefined, data.poses);
          else this.acceptHand(data.hands ?? [], data.latency ?? 0, data.time);
        } else if (data.type === 'error') {
          clearTimeout(timer);
          this.error = data.message ?? 'Tracking failed';
          this.busy[model] = false;
          if (this.ready) {
            this.failed = true;
            this.terminateWorkers();
            this.gpu.worker = null;
            this.ready = false;
            this.workerMode = false;
            void this.init().catch(error => { this.error = String(error); });
          } else if (!settled) {
            settled = true;
            reject(new Error(data.message));
          }
        }
      };

      worker.onerror = e => {
        clearTimeout(timer);
        if (!settled) { settled = true; reject(new Error(e.message)); }
      };

      worker.postMessage({
        type: 'init',
        role: model,
        wasmPath: this.wasmPath,
        posePath: this.posePath,
        handPath: this.handPath,
        bundlePath: new URL('wasm/vision_bundle.js', document.baseURI).href,
        delegate: this.delegatePreference,
        numPoses: this.numPoses,
      });
    });
  }

  private acceptPose(points: PosePoint[], latency: number, timestamp?: number, capturedAt?: number, poses?: PosePoint[][]) {
    const now = performance.now();
    this.poses = poses && poses.length ? poses : points.length ? [points] : [];
    this.landmarks = this.poses[0] ?? [];
    this.poseInference = latency;
    this.poseCapturedAt = capturedAt ?? timestamp ?? now;
    this.poseReceivedAt = now;
    this.poseVersion++;
    this.latency = timestamp ? Math.max(latency, now - timestamp) : latency;
    if (this.poses.some(pose => pose.length > 24)) this.lastSeen = now;
    this.busy.pose = false;
    this.recordFps('pose');
  }

  private acceptHand(hands: HandData[], latency: number, timestamp?: number, capturedAt?: number) {
    const now = performance.now();
    this.hands = hands;
    this.handInference = latency;
    this.handCapturedAt = capturedAt ?? timestamp ?? now;
    this.handReceivedAt = now;
    this.handVersion++;
    this.handLatency = timestamp ? Math.max(latency, now - timestamp) : latency;
    if (hands.length) this.handLastSeen = now;
    this.busy.hand = false;
    this.recordFps('hand');
  }

  private recordFps(model: Model) {
    const now = performance.now(), list = this.fpsTimes[model];
    list.push(now);
    while (list.length > 1 && now - list[0] > 1500) list.shift();
    const value = list.length > 1 ? (list.length - 1) * 1000 / (now - list[0]) : 0;
    if (model === 'pose') this.poseFps = value;
    else this.handFps = value;
  }

  private drawFrame(video: HTMLVideoElement) {
    const width = this.infer.width, height = this.infer.height;
    const w = video.videoWidth || width, h = video.videoHeight || height;
    const ratio = Math.min(width / w, height / h), dw = w * ratio, dh = h * ratio;
    this.ctx.save();
    this.ctx.fillStyle = '#07141e';
    this.ctx.fillRect(0, 0, width, height);
    this.ctx.translate(width, 0);
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(video, (width - dw) / 2, (height - dh) / 2, dw, dh);
    this.ctx.restore();
  }

  async update(video: HTMLVideoElement, fps = DEFAULT_TRACKING_FPS, videoFrameCount = 0) {
    const now = performance.now();
    const poseInterval = 1000 / clampPoseFps(fps);
    const handInterval = 1000 / handTargetFps(this.lite, fps);
    if (!this.ready || this.closed || video.readyState < 2) return;

    const models: Model[] = [];
    const freshFor = (m: Model) => videoFrameCount === 0 || videoFrameCount !== this.lastVideoFrameSent[m];
    if (freshFor('pose') && modelDue(this.lastFrame.pose, now, poseInterval, this.busy.pose)) models.push('pose');
    if (freshFor('hand') && modelDue(this.lastFrame.hand, now, handInterval, this.busy.hand)) models.push('hand');
    if (!models.length) return;

    this.drawFrame(video);
    for (const model of models) {
      const interval = model === 'pose' ? poseInterval : handInterval;
      this.lastFrame[model] = carryPhase(this.lastFrame[model], now, interval);
      this.lastVideoFrameSent[model] = videoFrameCount;
      this.frameTime[model] = Math.max(this.frameTime[model] + 1, now);
      this.busy[model] = true;
    }

    for (const model of models) {
      const worker = this.workers[model];
      const ts = this.frameTime[model];
      try {
        if (worker) {
          const bitmap = await createImageBitmap(this.canvas);
          if (this.closed || !this.workers[model]) {
            bitmap.close();
            this.busy[model] = false;
            return;
          }
          worker.postMessage({ type: 'frame', model, bitmap, timestamp: ts }, [bitmap]);
        } else if (model === 'pose' && this.pose) {
          const start = performance.now();
          const result = this.pose.detectForVideo(this.canvas, ts);
          const poses = result.landmarks as PosePoint[][];
          this.acceptPose(poses[0] ?? [], performance.now() - start, undefined, ts, poses);
          result.close();
        } else if (model === 'hand' && this.hand) {
          const start = performance.now();
          const result = this.hand.detectForVideo(this.canvas, ts);
          const hands: HandData[] = result.landmarks.map((points, i) => {
            const category = result.handedness[i]?.[0];
            const classified = classifyHandGesture(points, result.worldLandmarks?.[i]);
            return {
              landmarks: points,
              handedness: labels(category?.categoryName ?? '') ?? 'Right',
              confidence: category?.score ?? 0,
              gesture: classified.gesture,
              gestureConfidence: classified.confidence,
            };
          });
          this.acceptHand(hands, performance.now() - start, undefined, ts);
        }
      } catch (e) {
        this.busy[model] = false;
        const message = e instanceof Error ? e.message : String(e);
        this.error = message;
        if (!worker && this.delegates[model] === 'GPU') await this.fallbackModel(model, message);
      }
    }
  }

  private async fallbackModel(model: Model, reason: string) {
    if (!this.files) return;
    const { PoseLandmarker, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const files = this.files;
    this.backendNotes[model] = failureNote('runtime GPU error', reason);
    try {
      if (model === 'pose') {
        this.pose?.close();
        this.pose = await PoseLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: this.posePath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numPoses: this.numPoses,
          minPoseDetectionConfidence: .45,
          minPosePresenceConfidence: .45,
          minTrackingConfidence: .45,
          outputSegmentationMasks: false,
        });
      } else {
        this.hand?.close();
        this.hand = await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: this.handPath, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: .45,
          minHandPresenceConfidence: .45,
          minTrackingConfidence: .45,
        });
      }
      this.delegates[model] = 'CPU';
      this.error = '';
      this.lastFrame[model] = 0;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
  }

  resetTracking() {
    this.landmarks = [];
    this.poses = [];
    this.hands = [];
    this.lastSeen = 0;
    this.handLastSeen = 0;
    this.poseVersion = 0;
    this.handVersion = 0;
    this.busy = { pose: false, hand: false };
    this.lastFrame = { pose: 0, hand: 0 };
    this.lastVideoFrameSent = { pose: -1, hand: -1 };
    this.fpsTimes = { pose: [], hand: [] };
    this.poseInference = 0;
    this.handInference = 0;
    this.poseCapturedAt = 0;
    this.handCapturedAt = 0;
    this.poseReceivedAt = 0;
    this.handReceivedAt = 0;
  }

  close() {
    this.generation++;
    this.closed = true;
    this.ready = false;
    this.failed = false;
    this.workerMode = false;
    for (const cancel of this.initCancels) cancel();
    this.initCancels = [];
    this.terminateWorkers();
    this.gpu.worker = null;
    this.pose?.close();
    this.pose = null;
    this.hand?.close();
    this.hand = null;
    this.files = null;
    this.resetTracking();
  }
}
