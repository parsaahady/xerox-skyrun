import { clamp } from '../game/math';
import { OneEuroFilter } from '../game/Smoothing';
import { TUNING } from '../game/Tuning';
import { SENSITIVITY_GAIN } from './TrackingTypes';
import type { HandData, HandLabel, PosePoint, Sensitivity } from './TrackingTypes';

export const HAND_CONFIG = { ...TUNING.input.hand };

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Hand landmarks do not always populate visibility; handedness confidence is then the fallback. */
function reliable(p?: PosePoint) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
    && (p.presence === undefined || p.presence >= .25)
    && (p.visibility === undefined || p.visibility === 0 || p.visibility >= .25);
}

export function palmCenter(points: PosePoint[]): { x: number; y: number; scale: number; confidence: number } | null {
  const wrist = points[0];
  if (!reliable(wrist)) return null;
  const knuckles = [5, 9, 13, 17].map(i => points[i]).filter(reliable);
  if (knuckles.length < 2) return null;
  const middle = reliable(points[9]) ? points[9] : knuckles[0];
  const scale = Math.max(.045, Math.hypot(middle.x - wrist.x, middle.y - wrist.y));
  const confidence = [wrist, ...knuckles].map(p => p.presence ?? (p.visibility && p.visibility > 0 ? p.visibility : 1));
  return {
    x: (wrist.x + knuckles.reduce((sum, p) => sum + p.x, 0) / knuckles.length) / 2,
    y: (wrist.y + knuckles.reduce((sum, p) => sum + p.y, 0) / knuckles.length) / 2,
    scale,
    confidence: confidence.reduce((sum, v) => sum + v, 0) / confidence.length,
  };
}

export function normalizedAltitude(current: number, neutral: number, scale: number, sensitivity: Sensitivity = 'medium') {
  const delta = (neutral - current) / Math.max(.045, scale);
  const magnitude = Math.abs(delta);
  if (magnitude <= HAND_CONFIG.deadZone + 1e-9) return 0;
  if (magnitude >= HAND_CONFIG.deadZone + (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - HAND_CONFIG.deadZone) / (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export interface PlayerZone {
  x: number;
  y: number;
  shoulderWidth: number;
}

export class HandController {
  sensitivity: Sensitivity = 'medium';
  smoothing = HAND_CONFIG.smoothing;
  selected: HandLabel | null = null;
  preference: HandLabel | 'auto' = 'auto';
  neutral: { y: number; scale: number } | null = null;
  calibrating = false;
  progress = 0;
  valid = false;
  value = 0;
  turbo = false;
  gesture = 'NONE';
  confidence = 0;
  lastSeen = 0;
  visibleCount = 0;
  tentative: HandLabel | null = null;
  currentPalm: { x: number; y: number; scale: number } | null = null;

  private samples: { y: number; scale: number }[] = [];
  private holdMs = 0;
  private anchorY: number | null = null;
  private lastCalHand: HandLabel | null = null;
  private lastTick = -1;
  private fistSince = -1;
  private openSince = -1;
  private previousHand: HandData | null = null;
  private filteredTarget = 0;
  private lastSampleVersion = -1;
  private lastSampleTime = -1;
  private handFilter = new OneEuroFilter({
    tau: this.smoothing,
    beta: TUNING.input.oneEuro.handBeta,
    derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
  });

  private configureHandFilter() {
    this.handFilter.configure({
      tau: this.smoothing,
      beta: TUNING.input.oneEuro.handBeta,
      derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz,
    });
  }

  beginCalibration(preference: HandLabel | 'auto' = 'auto') {
    this.preference = preference;
    this.selected = preference === 'auto' ? null : preference;
    this.tentative = this.selected;
    this.neutral = null;
    this.calibrating = true;
    this.progress = 0;
    this.samples = [];
    this.holdMs = 0;
    this.anchorY = null;
    this.lastCalHand = null;
    this.lastTick = -1;
    this.value = 0;
    this.filteredTarget = 0;
    this.valid = false;
    this.gesture = 'NONE';
    this.currentPalm = null;
    this.lastSampleVersion = -1;
    this.lastSampleTime = -1;
    this.handFilter.reset(0);
    this.resetTurbo();
  }

  choose(label: HandLabel | 'auto') {
    this.preference = label;
    this.selected = label === 'auto' ? null : label;
    this.tentative = this.selected;
    this.neutral = null;
    this.samples = [];
    this.holdMs = 0;
    this.anchorY = null;
    this.progress = 0;
    this.calibrating = true;
    this.filteredTarget = 0;
    this.handFilter.reset(0);
    this.resetTurbo();
  }

  calibrateNow(hands: HandData[]) {
    const picked = this.select(hands);
    if (!picked) return false;
    this.selected = picked.hand.handedness;
    this.tentative = this.selected;
    this.neutral = { y: picked.palm.y, scale: picked.palm.scale };
    this.calibrating = false;
    this.progress = 1;
    this.value = 0;
    this.filteredTarget = 0;
    this.handFilter.reset(0);
    return true;
  }

  /** Allows starting a race body-only; the first hand raised later will auto-calibrate cleanly. */
  allowLateAutoLock() {
    this.calibrating = false;
    this.progress = this.neutral ? 1 : 0;
    this.value = 0;
    this.filteredTarget = 0;
    this.handFilter.reset(0);
    this.resetTurbo();
  }

  private select(hands: HandData[], ownerBody?: PlayerZone | null): { hand: HandData; palm: NonNullable<ReturnType<typeof palmCenter>> } | null {
    const candidates = hands
      .map(h => ({ hand: h, palm: palmCenter(h.landmarks) }))
      .filter((item): item is { hand: HandData; palm: NonNullable<ReturnType<typeof palmCenter>> } => {
        if ((item.hand.handedness !== 'Left' && item.hand.handedness !== 'Right')
          || item.hand.confidence < HAND_CONFIG.confidence
          || !item.palm) return false;
        // Anchor hand tracking to the locked foreground player so bystanders off to the side
        // or far behind can never hijack altitude or trigger turbo!
        if (ownerBody) {
          const maxDx = Math.max(.24, ownerBody.shoulderWidth * 2.15);
          const maxDy = Math.max(.45, ownerBody.shoulderWidth * 2.8);
          if (Math.abs(item.palm.x - ownerBody.x) > maxDx) return false;
          if (Math.abs(item.palm.y - ownerBody.y) > maxDy) return false;
          if (item.palm.scale < ownerBody.shoulderWidth * .14) return false;
        }
        return true;
      });
    this.visibleCount = candidates.length;
    if (!candidates.length) return null;

    // Once locked after calibration, never switch hands.
    if (this.selected && !this.calibrating) {
      return candidates.find(c => c.hand.handedness === this.selected) ?? null;
    }

    // Explicit preference (LEFT or RIGHT button).
    if (this.preference !== 'auto') {
      return candidates.find(c => c.hand.handedness === this.preference) ?? null;
    }

    // Smart auto-selection: single hand wins immediately; if two hands are visible,
    // pick the HIGHER raised hand (smallest y) with 0.04 hysteresis so there is NEVER a deadlock!
    if (candidates.length === 1) {
      this.tentative = candidates[0].hand.handedness;
      return candidates[0];
    }

    const sorted = [...candidates].sort((a, b) => {
      const aBias = a.hand.handedness === this.tentative ? -.04 : 0;
      const bBias = b.hand.handedness === this.tentative ? -.04 : 0;
      const diff = (a.palm.y + aBias) - (b.palm.y + bBias);
      if (Math.abs(diff) > .01) return diff;
      return a.hand.handedness === 'Right' ? -1 : 1;
    });
    this.tentative = sorted[0].hand.handedness;
    return sorted[0];
  }

  update(hands: HandData[], now: number, dt: number, sampleVersion?: number, ownerBody?: PlayerZone | null) {
    const stepMs = this.lastTick >= 0 ? clamp(now - this.lastTick, 0, 250) : Math.min(dt * 1000, 100);
    this.lastTick = now;
    const picked = this.select(hands, ownerBody);
    const hand = picked?.hand ?? null;
    const p = picked?.palm ?? null;

    if (hand && p) {
      this.valid = true;
      this.lastSeen = now;
      this.previousHand = hand;
      this.currentPalm = { x: p.x, y: p.y, scale: p.scale };
      this.gesture = hand.gesture || 'NONE';
      this.confidence = Math.min(hand.confidence, p.confidence);
    } else {
      const withinBlinkGrace = sampleVersion !== undefined
        && !this.calibrating
        && this.lastSeen > 0
        && now - this.lastSeen < HAND_CONFIG.blinkGraceMs;

      if (withinBlinkGrace) {
        return this.value;
      }

      this.valid = false;
      this.previousHand = null;
      this.currentPalm = null;
      this.gesture = 'NONE';
      this.confidence = 0;
      this.value = 0;
      this.filteredTarget = 0;
      this.handFilter.reset(0);
      this.resetTurbo();

      if (this.calibrating) {
        // Gentle decay after brief 280ms blink tolerance instead of wiping progress to 0%!
        const lostMs = this.lastSeen > 0 ? now - this.lastSeen : 9999;
        if (lostMs > 280) {
          this.holdMs = Math.max(0, this.holdMs - stepMs * HAND_CONFIG.calibrationDecayRate);
          if (this.holdMs === 0) { this.samples = []; this.anchorY = null; }
          this.progress = clamp(this.holdMs / HAND_CONFIG.neutralMs, 0, 1);
        }
      }
      return 0;
    }

    // Late auto-lock if the player started body-only and later raises a hand in-race.
    if (!this.calibrating && !this.neutral && !this.selected) {
      this.selected = hand.handedness;
      this.neutral = { y: p.y, scale: p.scale };
      this.progress = 1;
      this.handFilter.reset(0);
      this.filteredTarget = 0;
      return 0;
    }

    if (this.calibrating) {
      // If auto-selection switched to the other raised hand, start a clean sample window for it.
      if (this.lastCalHand && this.lastCalHand !== hand.handedness) {
        this.samples = [];
        this.holdMs = 0;
        this.anchorY = p.y;
      }
      this.lastCalHand = hand.handedness;
      if (this.anchorY === null) {
        this.anchorY = p.y;
      } else if (Math.abs(p.y - this.anchorY) > HAND_CONFIG.calibrationMoveTolerance) {
        this.anchorY = p.y;
        this.holdMs = Math.max(0, this.holdMs - stepMs * HAND_CONFIG.calibrationDecayRate);
        if (this.samples.length > 4) this.samples = this.samples.slice(-3);
      } else {
        this.anchorY += (p.y - this.anchorY) * .25;
        this.holdMs += stepMs > 0 ? stepMs : dt * 1000;
      }

      if (sampleVersion === undefined || sampleVersion !== this.lastSampleVersion) {
        this.samples.push({ y: p.y, scale: p.scale });
        if (this.samples.length > 24) this.samples.shift();
        if (sampleVersion !== undefined) this.lastSampleVersion = sampleVersion;
      }

      this.progress = clamp(this.holdMs / HAND_CONFIG.neutralMs, 0, 1);
      if (this.progress >= 1 && this.samples.length >= 1) {
        this.selected = hand.handedness;
        this.neutral = {
          y: median(this.samples.map(s => s.y)),
          scale: median(this.samples.map(s => s.scale)),
        };
        this.calibrating = false;
        this.filteredTarget = 0;
        this.handFilter.reset(0);
      }
      this.value = 0;
      this.resetTurbo();
      return 0;
    }

    if (!this.neutral) {
      this.handFilter.reset(0);
      return 0;
    }

    const target = normalizedAltitude(p.y, this.neutral.y, this.neutral.scale, this.sensitivity);
    const isFresh = sampleVersion === undefined
      || sampleVersion !== this.lastSampleVersion
      || (this.lastSampleTime >= 0 && now - this.lastSampleTime >= 45);
    if (isFresh) {
      const sampleDt = sampleVersion === undefined
        ? dt
        : this.lastSampleTime >= 0
          ? clamp((now - this.lastSampleTime) / 1000, 1 / 60, .25)
          : dt;
      this.configureHandFilter();
      this.filteredTarget = this.handFilter.filter(target, sampleDt);
      if (sampleVersion !== undefined) {
        this.lastSampleVersion = sampleVersion;
        this.lastSampleTime = now;
      }
    }

    if (sampleVersion === undefined) {
      this.value = this.filteredTarget;
    } else {
      const follow = 1 - Math.exp(-Math.max(dt, .001) / TUNING.input.oneEuro.renderFollowTau);
      this.value += (this.filteredTarget - this.value) * follow;
    }
    if (Math.abs(this.value) < .005) this.value = 0;

    const fist = hand.gesture === 'Closed_Fist' && hand.gestureConfidence >= HAND_CONFIG.gestureConfidence;
    if (fist) {
      if (this.fistSince < 0) this.fistSince = now;
      this.openSince = -1;
      if (now - this.fistSince >= HAND_CONFIG.fistOnMs) this.turbo = true;
    } else {
      this.fistSince = -1;
      if (this.turbo) {
        if (this.openSince < 0) this.openSince = now;
        if (now - this.openSince >= HAND_CONFIG.fistOffMs) this.turbo = false;
      } else {
        this.openSince = -1;
      }
    }
    return this.value;
  }

  get selectedHand() { return this.previousHand; }
  clearTurbo() { this.turbo = false; this.fistSince = -1; this.openSince = -1; }
  private resetTurbo() { this.clearTurbo(); }

  reset() {
    this.beginCalibration();
    this.calibrating = false;
    this.progress = 0;
    this.lastSeen = 0;
    this.previousHand = null;
    this.tentative = null;
    this.visibleCount = 0;
  }
}
