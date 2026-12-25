export interface DebugStats {
  now: number;
  cameraFps: number; videoWidth: number; videoHeight: number; inferWidth: number; inferHeight: number;
  poseInference: number; handInference: number;
  poseFps: number; handFps: number; targetFps: number; handTargetFps: number;
  poseAge: number; handAge: number; inputAge: number; inputSource: string;
  poseCapturedAt: number; poseReceivedAt: number; handCapturedAt: number; handReceivedAt: number;
  renderFps: number; loopFps: number; pixelRatio: number; phase: string; tracking: boolean; worker: boolean;
  lite: boolean; shadows: boolean; quality: string; renderCap: number;
  playerLock: { state: string; detected: number; shoulderWidth: number; takeovers: number };
  delegates: { pose: string; hand: string };
  delegateMode: string;
  requestedDelegates: { pose: string; hand: string };
  backendNotes: { pose: string; hand: string };
  gpuProbe: { available: boolean; vendor: string; renderer: string; software: boolean; scope: string };
  tuning: { bodySmoothing: number; handSmoothing: number; bodyBeta: number; handBeta: number };
  t90: {
    bodySmoothing: number; handSmoothing: number;
    lateralVelocity: number; verticalVelocity: number;
    steeringToLateralVelocity: number; handToVerticalVelocity: number;
    cameraPosition: number; cameraLook: number; steeringToCamera: number;
  };
}

export { firstOrderT90, cascadeT90 } from '../game/Smoothing';

export class DebugOverlay {
  readonly element: HTMLElement;
  visible = false;
  constructor(root: HTMLElement) {
    this.element = document.createElement('pre');
    this.element.id = 'debug-overlay';
    this.element.className = 'debug-overlay hidden';
    this.element.setAttribute('aria-hidden', 'true');
    root.appendChild(this.element);
  }
  toggle() {
    this.visible = !this.visible;
    this.element.classList.toggle('hidden', !this.visible);
    this.element.setAttribute('aria-hidden', String(!this.visible));
    if (!this.visible) this.element.textContent = '';
    return this.visible;
  }
  update(s: DebugStats) {
    if (!this.visible) return;
    const f = (v: number, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '—';
    const ts = (v: number) => v > 0 ? v.toFixed(0) : '—';
    const note = (v: string) => v || 'none';
    const gpuName = s.gpuProbe.renderer || s.gpuProbe.vendor || 'unknown';
    const softwareGl = s.gpuProbe.available && s.gpuProbe.software;
    this.element.textContent = [
      `DEBUG  t=${s.now.toFixed(0)} ms  phase=${s.phase}`,
      `CAMERA  ${f(s.cameraFps)} fps  video ${s.videoWidth}×${s.videoHeight}  infer ${s.inferWidth}×${s.inferHeight}  target pose ${s.targetFps} / hand ${s.handTargetFps} fps`,
      `INFER ms  pose ${f(s.poseInference)}  hand ${f(s.handInference)}`,
      `INFER fps  pose ${f(s.poseFps)}  hand ${f(s.handFps)}`,
      `FRAME AGE  body ${f(s.poseAge)} ms  cap ${ts(s.poseCapturedAt)}  rx ${ts(s.poseReceivedAt)}`,
      `FRAME AGE  hand ${f(s.handAge)} ms  cap ${ts(s.handCapturedAt)}  rx ${ts(s.handReceivedAt)}`,
      `INPUT AGE  ${f(s.inputAge)} ms  source ${s.inputSource}`,
      `RENDER  ${f(s.renderFps)} fps  loop ${f(s.loopFps)} fps  pixelRatio ${f(s.pixelRatio, 2)}  cap ${s.lite ? s.renderCap : 'rAF'}`,
      `MODE  lite ${s.lite ? 'ON' : 'OFF'}  shadows ${s.shadows ? 'ON' : 'OFF'}  quality ${s.quality}  tracking ${s.tracking ? 'ON' : 'OFF'}  worker ${s.worker ? 'yes' : 'no'}`,
      `PLAYER  lock ${s.playerLock.state}  detected ${s.playerLock.detected}  shoulder ${f(s.playerLock.shoulderWidth, 3)}  takeovers ${s.playerLock.takeovers}`,
      `DELEGATES  mode ${s.delegateMode}  requested pose ${s.requestedDelegates.pose} / hand ${s.requestedDelegates.hand}  active pose ${s.delegates.pose} / hand ${s.delegates.hand}${softwareGl ? '  [SOFTWARE GL]' : ''}`,
      `GL PROBE  ${s.gpuProbe.scope}  available ${s.gpuProbe.available ? 'yes' : 'no'}  software ${s.gpuProbe.software ? 'yes' : 'no'}  renderer "${gpuName}"  vendor "${s.gpuProbe.vendor || 'unknown'}"`,
      `BACKEND NOTES  pose ${note(s.backendNotes.pose)}  hand ${note(s.backendNotes.hand)}`,
      `SMOOTH 90%  body ${f(s.t90.bodySmoothing, 0)} ms  hand ${f(s.t90.handSmoothing, 0)} ms  (One Euro tau ${f(s.tuning.bodySmoothing, 3)} / ${f(s.tuning.handSmoothing, 3)} s, β ${f(s.tuning.bodyBeta, 2)} / ${f(s.tuning.handBeta, 2)})`,
      `PHYSICS 90%  lateral vel ${f(s.t90.lateralVelocity, 0)} ms  vertical vel ${f(s.t90.verticalVelocity, 0)} ms`,
      `CASCADE 90%  body→lateral vel ${f(s.t90.steeringToLateralVelocity, 0)} ms  hand→vertical vel ${f(s.t90.handToVerticalVelocity, 0)} ms`,
      `CAMERA 90%  follow ${f(s.t90.cameraPosition, 0)} ms  look ${f(s.t90.cameraLook, 0)} ms  steer→camera ${f(s.t90.steeringToCamera, 0)} ms`,
    ].join('\n');
  }
}
