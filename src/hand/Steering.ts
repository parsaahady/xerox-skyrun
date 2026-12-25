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

export interface BodyMetrics {
  x: number;
  y: number;
  shoulderWidth: number;
  /** Positive when screen-right shoulder dips below screen-left shoulder (leaning right). */
  tilt: number;
}

/**
 * Extracts shoulder-dominant body center, vertical shoulder height, and shoulder lean tilt.
 * Weighting shoulders heavily (80% shoulders / 20% hips when visible) makes upper-body leaning
 * left/right effortless even without stepping, while shoulder Y tracks slight rises & dips cleanly.
 */
export function bodyCenter(points: PosePoint[]): BodyMetrics | null {
  const l = points[11], r = points[12];
  if (!visible(l) || !visible(r)) return null;
  const shoulderWidth = Math.max(.06, Math.abs(l.x - r.x));
  const shoulderX = (l.x + r.x) / 2;
  const shoulderY = (l.y + r.y) / 2;
  const nose = points[0];
  // Blend shoulders + nose when visible for cleaner rise/dip altitude detection.
  const y = visible(nose) ? shoulderY * .72 + nose.y * .28 : shoulderY;
  const leftScreen = l.x <= r.x ? l : r;
  const rightScreen = l.x <= r.x ? r : l;
  const tilt = clamp((rightScreen.y - leftScreen.y) / shoulderWidth, -.6, .6);
  const lh = points[23], rh = points[24];
  const hips = visible(lh) && visible(rh);
  const x = hips ? shoulderX * .8 + ((lh.x + rh.x) / 2) * .2 : shoulderX;
  return { x, y, shoulderWidth, tilt };
}

/** Combines horizontal body/shoulder shift PLUS shoulder lean tilt for responsive effortless steering. */
export function normalizedSteering(
  current: number,
  neutral: number,
  shoulderWidth: number,
  sensitivity: Sensitivity = 'medium',
  invert = false,
  tiltDelta = 0,
) {
  const shift = (current - neutral) / Math.max(.06, shoulderWidth);
  const delta = (shift + tiltDelta * STEERING_CONFIG.tiltWeight) * (invert ? -1 : 1);
  const magnitude = Math.abs(delta);
  if (magnitude <= STEERING_CONFIG.deadZone + 1e-9) return 0;
  const span = STEERING_CONFIG.maxSteering - STEERING_CONFIG.deadZone;
  if (magnitude >= STEERING_CONFIG.deadZone + span / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - STEERING_CONFIG.deadZone) / span * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

/** Slight body rise (up -> positive climb) or dip (down -> negative descent) relative to calibrated shoulder height. */
export function normalizedBodyAltitude(
  currentY: number,
  neutralY: number,
  shoulderWidth: number,
  sensitivity: Sensitivity = 'medium',
) {
  const delta = (neutralY - currentY) / Math.max(.06, shoulderWidth);
  const magnitude = Math.abs(delta);
  if (magnitude <= STEERING_CONFIG.verticalDeadZone + 1e-9) return 0;
  const span = STEERING_CONFIG.maxVertical - STEERING_CONFIG.verticalDeadZone;
  if (magnitude >= STEERING_CONFIG.verticalDeadZone + span / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - STEERING_CONFIG.verticalDeadZone) / span * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export type CalibrationStage = 'neutral' | 'done';

export class SteeringController {
  sensitivity: Sensitivity = 'medium';
  verticalSensitivity: Sensitivity = 'medium';
  smoothing = STEERING_CONFIG.smoothing;
  verticalSmoothing = STEERING_CONFIG.verticalSmoothing;
  invert = false;
  neutral: { x: number; y: number; shoulderWidth: number; tilt: number } | null = null;
  value = 0;
  verticalValue = 0;
  bodyValid = false;
  calibrating = false;
  progress = 0;
  stage: CalibrationStage = 'neutral';
  bodyProgress = 0;
  currentBody: BodyMetrics | null = null;
  readonly hand = new HandController();

  private samples: BodyMetrics[] = [];
  private holdMs = 0;
  private anchorX: number | null = null;
  private anchorY: number | null = null;
  private lastTick = -1;
  private lastSeen = -1;
  private filteredTarget = 0;
  private filteredVertical = 0;
  private lastSampleVersion = -1;
  private lastSampleTime = -1;

  private bodyFilter = new OneEuroFilter({
    tau: this.smoothing,
    beta: TUNING.input.oneEuro.bodyBeta,
    derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
  });
  private verticalFilter = new OneEuroFilter({
    tau: this.verticalSmoothing,
    beta: TUNING.input.oneEuro.verticalBeta,
    derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
  });

  private configureFilters() {
    this.bodyFilter.configure({
      tau: this.smoothing,
      beta: TUNING.input.oneEuro.bodyBeta,
      derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
    });
    this.verticalFilter.configure({
      tau: this.verticalSmoothing,
      beta: TUNING.input.oneEuro.verticalBeta,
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
    this.anchorY = null;
    this.lastTick = -1;
    this.neutral = null;
    this.value = 0;
    this.verticalValue = 0;
    this.filteredTarget = 0;
    this.filteredVertical = 0;
    this.lastSampleVersion = -1;
    this.lastSampleTime = -1;
    this.bodyFilter.reset(0);
    this.verticalFilter.reset(0);
    this.hand.beginCalibration(preference);
  }

  chooseHand(label: HandLabel | 'auto') {
    this.hand.choose(label);
  }

  /** Instant one-shot calibration using current body pose (hand needs no calibration!). */
  calibrateNow(points: PosePoint[], hands: HandData[] = []) {
    const p = bodyCenter(points);
    if (!p) return false;
    this.neutral = { x: p.x, y: p.y, shoulderWidth: p.shoulderWidth, tilt: p.tilt };
    this.value = 0;
    this.verticalValue = 0;
    this.filteredTarget = 0;
    this.filteredVertical = 0;
    this.bodyFilter.reset(0);
    this.verticalFilter.reset(0);
    this.hand.calibrateNow(hands);
    this.stage = 'done';
    this.calibrating = false;
    this.bodyProgress = 1;
    this.progress = 1;
    return true;
  }

  completeBodyOnly() {
    const p = this.currentBody;
    if (!this.samples.length && !p) return false;
    this.neutral = this.samples.length
      ? {
          x: median(this.samples.map(s => s.x)),
          y: median(this.samples.map(s => s.y)),
          shoulderWidth: median(this.samples.map(s => s.shoulderWidth)),
          tilt: median(this.samples.map(s => s.tilt)),
        }
      : { x: p!.x, y: p!.y, shoulderWidth: p!.shoulderWidth, tilt: p!.tilt };
    this.stage = 'done';
    this.calibrating = false;
    this.bodyProgress = 1;
    this.progress = 1;
    this.value = 0;
    this.verticalValue = 0;
    this.filteredTarget = 0;
    this.filteredVertical = 0;
    this.bodyFilter.reset(0);
    this.verticalFilter.reset(0);
    return true;
  }

  keyboardCalibration() {
    this.neutral = { x: .5, y: .35, shoulderWidth: .2, tilt: 0 };
    this.value = 0;
    this.verticalValue = 0;
    this.filteredTarget = 0;
    this.filteredVertical = 0;
    this.bodyFilter.reset(0);
    this.verticalFilter.reset(0);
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

    // Hand runs solely for Boost/Turbo anchored to the locked player's personal zone.
    this.hand.update(hands, now, dt, handVersion, p);

    if (this.calibrating) {
      if (p) {
        if (this.anchorX === null || this.anchorY === null) {
          this.anchorX = p.x;
          this.anchorY = p.y;
        } else if (Math.hypot(p.x - this.anchorX, p.y - this.anchorY) > STEERING_CONFIG.calibrationMoveTolerance) {
          this.anchorX = p.x;
          this.anchorY = p.y;
          this.holdMs = Math.max(0, this.holdMs - stepMs * STEERING_CONFIG.calibrationDecayRate);
          if (this.samples.length > 4) this.samples = this.samples.slice(-3);
        } else {
          this.anchorX += (p.x - this.anchorX) * .25;
          this.anchorY += (p.y - this.anchorY) * .25;
          this.holdMs += stepMs > 0 ? stepMs : dt * 1000;
        }

        if (poseVersion === undefined || poseVersion !== this.lastSampleVersion) {
          this.samples.push({ ...p });
          if (this.samples.length > 24) this.samples.shift();
          if (poseVersion !== undefined) this.lastSampleVersion = poseVersion;
        }
      } else {
        const lostMs = this.lastSeen >= 0 ? now - this.lastSeen : 9999;
        if (lostMs > 280) {
          this.holdMs = Math.max(0, this.holdMs - stepMs * STEERING_CONFIG.calibrationDecayRate);
          if (this.holdMs === 0) { this.samples = []; this.anchorX = null; this.anchorY = null; }
        }
      }

      // Single-step 0.5s body-only calibration locks BOTH horizontal center/tilt AND vertical shoulder height!
      this.bodyProgress = clamp(this.holdMs / STEERING_CONFIG.calibrationMs, 0, 1);
      this.progress = this.bodyProgress;

      if (this.bodyProgress >= 1 && this.samples.length >= 1) {
        this.neutral = {
          x: median(this.samples.map(s => s.x)),
          y: median(this.samples.map(s => s.y)),
          shoulderWidth: median(this.samples.map(s => s.shoulderWidth)),
          tilt: median(this.samples.map(s => s.tilt)),
        };
        this.stage = 'done';
        this.calibrating = false;
        this.progress = 1;
        this.value = 0;
        this.verticalValue = 0;
        this.filteredTarget = 0;
        this.filteredVertical = 0;
        this.bodyFilter.reset(0);
        this.verticalFilter.reset(0);
      }
      return this.output();
    }

    if (!this.neutral) {
      this.value = 0;
      this.verticalValue = 0;
      this.filteredTarget = 0;
      this.filteredVertical = 0;
      this.bodyFilter.reset(0);
      this.verticalFilter.reset(0);
      return this.output();
    }

    const lost = this.lastSeen >= 0 ? now - this.lastSeen : 9999;
    if (p) {
      const tiltDelta = p.tilt - this.neutral.tilt;
      // Compensate slight geometric shoulder drop during sideways lean so banking never accidentally dives!
      const compensatedY = p.y - Math.abs(tiltDelta) * .16 * this.neutral.shoulderWidth;
      const targetSteer = normalizedSteering(p.x, this.neutral.x, this.neutral.shoulderWidth, this.sensitivity, this.invert, tiltDelta);
      const targetAlt = normalizedBodyAltitude(compensatedY, this.neutral.y, this.neutral.shoulderWidth, this.verticalSensitivity);

      const isFresh = poseVersion === undefined
        || poseVersion !== this.lastSampleVersion
        || (this.lastSampleTime >= 0 && now - this.lastSampleTime >= 45);
      if (isFresh) {
        const sampleDt = poseVersion === undefined
          ? dt
          : this.lastSampleTime >= 0
            ? clamp((now - this.lastSampleTime) / 1000, 1 / 60, .25)
            : dt;
        this.configureFilters();
        this.filteredTarget = this.bodyFilter.filter(targetSteer, sampleDt);
        this.filteredVertical = this.verticalFilter.filter(targetAlt, sampleDt);
        if (poseVersion !== undefined) {
          this.lastSampleVersion = poseVersion;
          this.lastSampleTime = now;
        }
      }
      if (poseVersion === undefined) {
        this.value = this.filteredTarget;
        this.verticalValue = this.filteredVertical;
      } else {
        const follow = 1 - Math.exp(-Math.max(dt, .001) / TUNING.input.oneEuro.renderFollowTau);
        this.value += (this.filteredTarget - this.value) * follow;
        this.verticalValue += (this.filteredVertical - this.verticalValue) * follow;
      }
      if (Math.abs(this.value) < .005) this.value = 0;
      if (Math.abs(this.verticalValue) < .005) this.verticalValue = 0;
    } else if (lost < STEERING_CONFIG.graceMs) {
      // Preserve steering briefly, gently hold altitude neutral on short dropout.
      this.verticalValue = 0;
      this.filteredVertical = 0;
      this.verticalFilter.reset(0);
    } else if (lost < STEERING_CONFIG.neutralAfterMs) {
      this.configureFilters();
      this.filteredTarget = this.bodyFilter.filter(0, dt);
      this.value = this.filteredTarget;
      this.verticalValue = 0;
      this.filteredVertical = 0;
      if (Math.abs(this.value) < .005) this.value = 0;
    } else {
      this.value = 0;
      this.verticalValue = 0;
      this.filteredTarget = 0;
      this.filteredVertical = 0;
      this.bodyFilter.reset(0);
      this.verticalFilter.reset(0);
      return this.output();
    }
    return this.output();
  }

  private output(): ControlOutput {
    return {
      steering: this.value,
      verticalInput: this.verticalValue,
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
    this.verticalValue = 0;
    this.filteredTarget = 0;
    this.filteredVertical = 0;
    this.bodyValid = false;
    this.currentBody = null;
    this.samples = [];
    this.holdMs = 0;
    this.anchorX = null;
    this.anchorY = null;
    this.lastTick = -1;
    this.lastSeen = -1;
    this.lastSampleVersion = -1;
    this.lastSampleTime = -1;
    this.bodyFilter.reset(0);
    this.verticalFilter.reset(0);
    this.hand.reset();
  }
}
