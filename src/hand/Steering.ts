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

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function bodyCenter(points: PosePoint[]): { x: number; y: number; shoulderWidth: number } | null {
  const l = points[11], r = points[12];
  if (!visible(l) || !visible(r)) return null;
  const shoulderWidth = Math.max(.06, Math.abs(l.x - r.x));
  const lh = points[23], rh = points[24];
  const hips = visible(lh) && visible(rh);
  return {
    x: hips ? (l.x + r.x + lh.x + rh.x) / 4 : (l.x + r.x) / 2,
    y: hips ? (l.y + r.y + lh.y + rh.y) / 4 : (l.y + r.y) / 2,
    shoulderWidth,
  };
}

export function normalizedSteering(current: number, neutral: number, shoulderWidth: number, sensitivity: Sensitivity = 'medium', invert = false) {
  const delta = (current - neutral) / Math.max(.06, shoulderWidth) * (invert ? -1 : 1);
  const magnitude = Math.abs(delta);
  if (magnitude <= STEERING_CONFIG.deadZone + 1e-9) return 0;
  if (magnitude >= STEERING_CONFIG.deadZone + (STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone) / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - STEERING_CONFIG.deadZone) / (STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export type CalibrationStage = 'neutral' | 'done';

export class SteeringController {
  sensitivity: Sensitivity = 'medium';
  smoothing = STEERING_CONFIG.smoothing;
  invert = false;
  neutral: { x: number; shoulderWidth: number } | null = null;
  value = 0;
  bodyValid = false;
  calibrating = false;
  progress = 0;
  stage: CalibrationStage = 'neutral';
  bodyProgress = 0;
  currentBody: { x: number; y: number; shoulderWidth: number } | null = null;
  readonly hand = new HandController();

  private samples: { x: number; width: number }[] = [];
  private holdMs = 0;
  private anchorX: number | null = null;
  private lastTick = -1;
  private lastSeen = -1;
  private filteredTarget = 0;
  private lastSampleVersion = -1;
  private lastSampleTime = -1;
  private bodyFilter = new OneEuroFilter({
    tau: this.smoothing,
    beta: TUNING.input.oneEuro.bodyBeta,
    derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
  });

  private configureBodyFilter() {
    this.bodyFilter.configure({
      tau: this.smoothing,
      beta: TUNING.input.oneEuro.bodyBeta,
      derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
    });
  }

  beginCalibration(preference: HandLabel | 'auto' = 'auto') {
    this.calibrating = true;
    this.progress = 0;
    this.bodyProgress = 0;
    this.stage = 'neutral';
    this.samples = [];
    this.holdMs = 0;
    this.anchorX = null;
    this.lastTick = -1;
    this.neutral = null;
    this.value = 0;
    this.filteredTarget = 0;
    this.lastSampleVersion = -1;
    this.lastSampleTime = -1;
    this.bodyFilter.reset(0);
    this.hand.beginCalibration(preference);
  }

  chooseHand(label: HandLabel | 'auto') {
    this.hand.choose(label);
    if (!this.calibrating) this.beginCalibration(label);
  }

  /** Instant one-shot calibration using current pose (and optional hand). */
  calibrateNow(points: PosePoint[], hands: HandData[] = []) {
    const p = bodyCenter(points);
    if (!p) return false;
    this.neutral = { x: p.x, shoulderWidth: p.shoulderWidth };
    this.value = 0;
    this.filteredTarget = 0;
    this.bodyFilter.reset(0);
    if (!this.hand.calibrateNow(hands)) this.hand.allowLateAutoLock();
    this.stage = 'done';
    this.calibrating = false;
    this.bodyProgress = 1;
    this.progress = 1;
    return true;
  }

  /** Finish calibration immediately using body neutral (hand auto-locks whenever raised). */
  completeBodyOnly() {
    const p = this.currentBody;
    if (!this.samples.length && !p) return false;
    this.neutral = this.samples.length
      ? { x: median(this.samples.map(s => s.x)), shoulderWidth: median(this.samples.map(s => s.width)) }
      : { x: p!.x, shoulderWidth: p!.shoulderWidth };
    this.hand.allowLateAutoLock();
    this.stage = 'done';
    this.calibrating = false;
    this.bodyProgress = 1;
    this.progress = 1;
    this.value = 0;
    this.filteredTarget = 0;
    this.bodyFilter.reset(0);
    return true;
  }

  keyboardCalibration() {
    this.neutral = { x: .5, shoulderWidth: .2 };
    this.value = 0;
    this.filteredTarget = 0;
    this.bodyFilter.reset(0);
    this.hand.calibrating = false;
    this.hand.progress = 1;
    this.calibrating = false;
    this.stage = 'done';
    this.bodyProgress = 1;
    this.progress = 1;
  }

  update(points: PosePoint[], hands: HandData[], now: number, dt: number, poseVersion?: number, handVersion?: number): ControlOutput {
    const stepMs = this.lastTick >= 0 ? clamp(now - this.lastTick, 0, 250) : Math.min(dt * 1000, 100);
    this.lastTick = now;
    const p = bodyCenter(points);
    this.bodyValid = !!p;
    this.currentBody = p;
    if (p) this.lastSeen = now;

    if (this.calibrating) {
      this.hand.update(hands, now, dt, handVersion, p);

      if (p) {
        if (this.anchorX === null) {
          this.anchorX = p.x;
        } else if (Math.abs(p.x - this.anchorX) > STEERING_CONFIG.calibrationMoveTolerance) {
          this.anchorX = p.x;
          this.holdMs = Math.max(0, this.holdMs - stepMs * STEERING_CONFIG.calibrationDecayRate);
          if (this.samples.length > 4) this.samples = this.samples.slice(-3);
        } else {
          this.anchorX += (p.x - this.anchorX) * .25;
          this.holdMs += stepMs > 0 ? stepMs : dt * 1000;
        }

        if (poseVersion === undefined || poseVersion !== this.lastSampleVersion) {
          this.samples.push({ x: p.x, width: p.shoulderWidth });
          if (this.samples.length > 24) this.samples.shift();
          if (poseVersion !== undefined) this.lastSampleVersion = poseVersion;
        }
      } else {
        const lostMs = this.lastSeen >= 0 ? now - this.lastSeen : 9999;
        if (lostMs > 280) {
          this.holdMs = Math.max(0, this.holdMs - stepMs * STEERING_CONFIG.calibrationDecayRate);
          if (this.holdMs === 0) { this.samples = []; this.anchorX = null; }
        }
      }

      this.bodyProgress = clamp(this.holdMs / STEERING_CONFIG.calibrationMs, 0, 1);
      // Combined progress reflects both body and hand clearly so the bar never feels mysteriously stuck.
      this.progress = this.bodyProgress * .5 + this.hand.progress * .5;

      if (this.bodyProgress >= 1 && this.samples.length >= 1 && this.hand.neutral) {
        this.neutral = {
          x: median(this.samples.map(s => s.x)),
          shoulderWidth: median(this.samples.map(s => s.width)),
        };
        this.stage = 'done';
        this.calibrating = false;
        this.progress = 1;
        this.value = 0;
        this.filteredTarget = 0;
        this.bodyFilter.reset(0);
      }
      return this.output();
    }

    this.hand.update(hands, now, dt, handVersion, p);
    if (!this.neutral) {
      this.value = 0;
      this.filteredTarget = 0;
      this.bodyFilter.reset(0);
      return this.output();
    }

    const lost = this.lastSeen >= 0 ? now - this.lastSeen : 9999;
    if (p) {
      const target = normalizedSteering(p.x, this.neutral.x, this.neutral.shoulderWidth, this.sensitivity, this.invert);
      const isFresh = poseVersion === undefined
        || poseVersion !== this.lastSampleVersion
        || (this.lastSampleTime >= 0 && now - this.lastSampleTime >= 45);
      if (isFresh) {
        const sampleDt = poseVersion === undefined
          ? dt
          : this.lastSampleTime >= 0
            ? clamp((now - this.lastSampleTime) / 1000, 1 / 60, .25)
            : dt;
        this.configureBodyFilter();
        this.filteredTarget = this.bodyFilter.filter(target, sampleDt);
        if (poseVersion !== undefined) {
          this.lastSampleVersion = poseVersion;
          this.lastSampleTime = now;
        }
      }
      if (poseVersion === undefined) {
        this.value = this.filteredTarget;
      } else {
        const follow = 1 - Math.exp(-Math.max(dt, .001) / TUNING.input.oneEuro.renderFollowTau);
        this.value += (this.filteredTarget - this.value) * follow;
      }
      if (Math.abs(this.value) < .005) this.value = 0;
    } else if (lost < STEERING_CONFIG.graceMs) {
      // Preserve last steering briefly through short dropouts.
    } else if (lost < STEERING_CONFIG.neutralAfterMs) {
      this.configureBodyFilter();
      this.filteredTarget = this.bodyFilter.filter(0, dt);
      this.value = this.filteredTarget;
      if (Math.abs(this.value) < .005) this.value = 0;
    } else {
      this.value = 0;
      this.filteredTarget = 0;
      this.bodyFilter.reset(0);
      return this.output();
    }
    return this.output();
  }

  private output(): ControlOutput {
    return {
      steering: this.value,
      verticalInput: this.hand.value,
      turbo: this.hand.turbo,
      trackingValid: this.bodyValid || this.hand.valid,
    };
  }

  get control(): ControlOutput { return this.output(); }

  reset() {
    this.neutral = null;
    this.calibrating = false;
    this.progress = 0;
    this.bodyProgress = 0;
    this.stage = 'neutral';
    this.value = 0;
    this.filteredTarget = 0;
    this.bodyValid = false;
    this.currentBody = null;
    this.samples = [];
    this.holdMs = 0;
    this.anchorX = null;
    this.lastTick = -1;
    this.lastSeen = -1;
    this.lastSampleVersion = -1;
    this.lastSampleTime = -1;
    this.bodyFilter.reset(0);
    this.hand.reset();
  }
}
