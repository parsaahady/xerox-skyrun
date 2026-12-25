import { clamp } from '../game/math';
import { OneEuroFilter } from '../game/Smoothing';
import { TUNING } from '../game/Tuning';
import { HandController } from './HandControl';
import { SENSITIVITY_GAIN } from './TrackingTypes';
import type { ControlOutput, HandData, HandLabel, PosePoint, Sensitivity } from './TrackingTypes';
export type { ControlOutput, HandData, HandLabel, PosePoint, Sensitivity } from './TrackingTypes';
export { SENSITIVITY_GAIN } from './TrackingTypes';

export const STEERING_CONFIG = { ...TUNING.input.steering };
const visible = (p?: PosePoint) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 1) > .25;

export function bodyCenter(points: PosePoint[]): { x: number; y: number; shoulderWidth: number } | null {
  const l = points[11], r = points[12];
  if (!visible(l) || !visible(r)) return null;
  const shoulderWidth = Math.max(.06, Math.abs(l.x - r.x));
  const lh = points[23], rh = points[24];
  const hips = visible(lh) && visible(rh);
  return { x: hips ? (l.x + r.x + lh.x + rh.x) / 4 : (l.x + r.x) / 2, y: hips ? (l.y + r.y + lh.y + rh.y) / 4 : (l.y + r.y) / 2, shoulderWidth };
}
export function normalizedSteering(current: number, neutral: number, shoulderWidth: number, sensitivity: Sensitivity = 'medium', invert = false) {
  const delta = (current - neutral) / Math.max(.06, shoulderWidth) * (invert ? -1 : 1);
  const magnitude = Math.abs(delta);
  if (magnitude <= STEERING_CONFIG.deadZone + 1e-9) return 0;
  if (magnitude >= STEERING_CONFIG.deadZone + (STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone) / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - STEERING_CONFIG.deadZone) / (STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export type CalibrationStage = 'neutral' | 'left' | 'right' | 'done';
export class SteeringController {
  sensitivity: Sensitivity = 'medium'; smoothing = STEERING_CONFIG.smoothing; invert = false;
  neutral: { x: number; shoulderWidth: number } | null = null;
  value = 0; bodyValid = false; calibrating = false; progress = 0; stage: CalibrationStage = 'neutral'; leftTest = false; rightTest = false;
  readonly hand = new HandController();
  private samples: { x: number; width: number }[] = []; private started = -1; private lastSeen = -1; private testStarted = -1; private lastTest = 0;
  private bodyFilter = new OneEuroFilter({ tau: this.smoothing, beta: TUNING.input.oneEuro.bodyBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz });
  private configureBodyFilter() { this.bodyFilter.configure({ tau: this.smoothing, beta: TUNING.input.oneEuro.bodyBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz }); }
  beginCalibration(preference: HandLabel | 'auto' = 'auto') { this.calibrating = true; this.progress = 0; this.stage = 'neutral'; this.leftTest = false; this.rightTest = false; this.samples = []; this.started = -1; this.testStarted = -1; this.lastTest = 0; this.neutral = null; this.value = 0; this.bodyFilter.reset(0); this.hand.beginCalibration(preference); }
  chooseHand(label: HandLabel | 'auto') { this.hand.choose(label); if (this.stage !== 'neutral') { this.stage = 'neutral'; this.leftTest = false; this.rightTest = false; this.calibrating = true; this.progress = 0; this.samples = []; this.started = -1; this.testStarted = -1; } }
  calibrateNow(points: PosePoint[], hands: HandData[] = []) { const p = bodyCenter(points); if (!p) return false; this.neutral = { x: p.x, shoulderWidth: p.shoulderWidth }; this.value = 0; this.bodyFilter.reset(0); this.hand.calibrateNow(hands); this.stage = 'left'; this.progress = 0; return true; }
  keyboardCalibration() { this.neutral = { x: .5, shoulderWidth: .2 }; this.value = 0; this.bodyFilter.reset(0); this.hand.calibrating = false; this.hand.progress = 1; this.calibrating = false; this.stage = 'done'; this.leftTest = true; this.rightTest = true; this.progress = 1; }
  update(points: PosePoint[], hands: HandData[], now: number, dt: number): ControlOutput {
    const p = bodyCenter(points); this.bodyValid = !!p; if (p) this.lastSeen = now;
    if (this.calibrating) {
      this.hand.update(hands, now, dt);
      if (this.stage === 'neutral') {
        if (!p || !this.hand.valid) { this.started = -1; this.samples = []; this.progress = 0; return this.output(); }
        if (this.samples.length && Math.abs(p.x - this.samples[this.samples.length - 1].x) > .035) { this.started = -1; this.samples = []; this.progress = 0; }
        if (this.started < 0) this.started = now;
        this.samples.push({ x: p.x, width: p.shoulderWidth });
        this.progress = clamp((now - this.started) / STEERING_CONFIG.calibrationMs, 0, 1) * .34;
        if (this.progress >= .34 && this.hand.neutral) { const n = this.samples.length; this.neutral = { x: this.samples.reduce((s, v) => s + v.x, 0) / n, shoulderWidth: this.samples.reduce((s, v) => s + v.width, 0) / n }; this.stage = 'left'; this.testStarted = -1; this.progress = .34; }
        return this.output();
      }
      if (this.neutral && p) {
        const direction = normalizedSteering(p.x, this.neutral.x, this.neutral.shoulderWidth, this.sensitivity, false);
        this.value = direction;
        const sign = this.stage === 'left' ? -1 : 1;
        if (direction * sign >= STEERING_CONFIG.directionThreshold) { if (this.testStarted < 0) this.testStarted = now; if (now - this.testStarted >= STEERING_CONFIG.directionTestMs) { if (this.stage === 'left') { this.leftTest = true; this.stage = 'right'; this.testStarted = -1; this.progress = .67; } else { this.rightTest = true; this.stage = 'done'; this.calibrating = false; this.progress = 1; this.value = 0; this.bodyFilter.reset(0); } } }
        else this.testStarted = -1;
        if (this.stage !== 'done') this.progress = (this.stage === 'left' ? .34 : .67) + clamp((this.testStarted >= 0 ? now - this.testStarted : 0) / STEERING_CONFIG.directionTestMs, 0, 1) * .33;
        this.lastTest = direction;
      } else { this.value = 0; this.testStarted = -1; }
      return this.output();
    }
    this.hand.update(hands, now, dt);
    if (!this.neutral) { this.value = 0; this.bodyFilter.reset(0); return this.output(); }
    const lost = now - this.lastSeen;
    if (p) {
      const target = normalizedSteering(p.x, this.neutral.x, this.neutral.shoulderWidth, this.sensitivity, this.invert);
      this.configureBodyFilter(); this.value = this.bodyFilter.filter(target, dt);
      if (Math.abs(this.value) < .005) this.value = 0;
    } else if (lost < STEERING_CONFIG.graceMs) {
      // Preserve the last steering value briefly through tracking dropouts.
    } else if (lost < STEERING_CONFIG.neutralAfterMs) {
      this.configureBodyFilter(); this.value = this.bodyFilter.filter(0, dt);
      if (Math.abs(this.value) < .005) this.value = 0;
    } else {
      this.value = 0; this.bodyFilter.reset(0); return this.output();
    }
    return this.output();
  }
  private output(): ControlOutput { return { steering: this.value, verticalInput: this.hand.value, turbo: this.hand.turbo, trackingValid: this.bodyValid || this.hand.valid }; }
  get control(): ControlOutput { return this.output(); }
  get testDirection() { return this.lastTest; }
  reset() { this.neutral = null; this.calibrating = false; this.progress = 0; this.stage = 'neutral'; this.value = 0; this.bodyValid = false; this.leftTest = false; this.rightTest = false; this.samples = []; this.started = -1; this.lastSeen = -1; this.testStarted = -1; this.lastTest = 0; this.bodyFilter.reset(0); this.hand.reset(); }
}
