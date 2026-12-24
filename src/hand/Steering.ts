import { clamp } from '../game/math';

export type ControlMode = 'body' | 'hand';
export type Sensitivity = 'low' | 'medium' | 'high';
export interface PosePoint { x: number; y: number; z?: number; visibility?: number; }
export const STEERING_CONFIG = { deadZone: .08, maxSteering: .35, smoothing: .14, graceMs: 500, neutralAfterMs: 1000, calibrationMs: 700 };
export const SENSITIVITY_GAIN: Record<Sensitivity, number> = { low: .75, medium: 1, high: 1.25 };
const visible = (p?: PosePoint) => !!p && (p.visibility ?? 1) > .25;

export function bodyCenter(points: PosePoint[]): { x: number; y: number; shoulderWidth: number } | null {
  const l = points[11], r = points[12];
  if (!visible(l) || !visible(r)) return null;
  const shoulderWidth = Math.max(.06, Math.abs(l.x - r.x));
  const lh = points[23], rh = points[24];
  const hips = visible(lh) && visible(rh);
  return { x: hips ? (l.x + r.x + lh.x + rh.x) / 4 : (l.x + r.x) / 2, y: hips ? (l.y + r.y + lh.y + rh.y) / 4 : (l.y + r.y) / 2, shoulderWidth };
}
export function controlPoint(points: PosePoint[], mode: ControlMode) {
  const body = bodyCenter(points);
  if (!body) return null;
  if (mode === 'body') return body;
  const wrist = points[16];
  return visible(wrist) ? { x: wrist.x, y: wrist.y, shoulderWidth: body.shoulderWidth } : null;
}
export function normalizedSteering(current: number, neutral: number, shoulderWidth: number, sensitivity: Sensitivity = 'medium') {
  const delta = (current - neutral) / Math.max(.06, shoulderWidth);
  const magnitude = Math.abs(delta);
  if (magnitude <= STEERING_CONFIG.deadZone) return 0;
  return clamp(Math.sign(delta) * (magnitude - STEERING_CONFIG.deadZone) / (STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export class SteeringController {
  mode: ControlMode = 'body';
  sensitivity: Sensitivity = 'medium';
  neutral: { x: number; shoulderWidth: number } | null = null;
  value = 0;
  calibrating = false;
  progress = 0;
  private samples: { x: number; width: number }[] = [];
  private started = 0;
  private lastSeen = 0;
  beginCalibration() { this.calibrating = true; this.progress = 0; this.samples = []; this.started = 0; this.neutral = null; this.value = 0; }
  setMode(mode: ControlMode) { if (this.mode === mode) return; this.mode = mode; this.beginCalibration(); }
  calibrateNow(points: PosePoint[]) { const p = controlPoint(points, this.mode); if (!p) return false; this.neutral = { x: p.x, shoulderWidth: p.shoulderWidth }; this.calibrating = false; this.progress = 1; this.value = 0; return true; }
  update(points: PosePoint[], now: number, dt: number) {
    const p = controlPoint(points, this.mode);
    if (p) this.lastSeen = now;
    if (this.calibrating) {
      if (!p) { this.started = 0; this.samples = []; this.progress = 0; return 0; }
      if (this.samples.length) {
        const prev = this.samples[this.samples.length - 1];
        if (Math.abs(p.x - prev.x) > .035) { this.started = 0; this.samples = []; this.progress = 0; return 0; }
      }
      if (!this.started) this.started = now;
      this.samples.push({ x: p.x, width: p.shoulderWidth });
      this.progress = clamp((now - this.started) / STEERING_CONFIG.calibrationMs, 0, 1);
      if (this.progress >= 1) {
        const n = this.samples.length;
        this.neutral = { x: this.samples.reduce((s, v) => s + v.x, 0) / n, shoulderWidth: this.samples.reduce((s, v) => s + v.width, 0) / n };
        this.calibrating = false;
      }
      return 0;
    }
    if (!this.neutral) return 0;
    const lost = now - this.lastSeen;
    let target = 0;
    if (p) target = normalizedSteering(p.x, this.neutral.x, this.neutral.shoulderWidth, this.sensitivity);
    else if (lost < STEERING_CONFIG.graceMs) target = this.value;
    else if (lost < STEERING_CONFIG.neutralAfterMs) target = 0;
    else { this.value = 0; return 0; }
    const alpha = 1 - Math.exp(-dt / STEERING_CONFIG.smoothing);
    this.value += (target - this.value) * alpha;
    return this.value;
  }
  reset() { this.neutral = null; this.calibrating = false; this.progress = 0; this.value = 0; this.samples = []; this.started = 0; this.lastSeen = 0; }
}
