import { clamp } from '../game/math';
import { TUNING } from '../game/Tuning';
import type { HandData, HandLabel, PosePoint, Sensitivity } from './TrackingTypes';
import { SENSITIVITY_GAIN } from './TrackingTypes';

export const HAND_CONFIG = { ...TUNING.input.hand };

export interface PlayerZone {
  x: number;
  y: number;
  shoulderWidth: number;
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

/** Legacy helper kept for compatibility; altitude is now body-driven while hand drives Boost/Turbo only. */
export function normalizedAltitude(current: number, neutral: number, scale: number, sensitivity: Sensitivity = 'medium') {
  const delta = (neutral - current) / Math.max(.045, scale);
  const magnitude = Math.abs(delta);
  if (magnitude <= HAND_CONFIG.deadZone + 1e-9) return 0;
  if (magnitude >= HAND_CONFIG.deadZone + (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - HAND_CONFIG.deadZone) / (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

/**
 * HandController is dedicated exclusively to Boost/Turbo via Closed_Fist.
 * Either hand inside the locked player's personal zone activates Boost with zero calibration required!
 */
export class HandController {
  sensitivity: Sensitivity = 'medium';
  smoothing = HAND_CONFIG.smoothing;
  selected: HandLabel | null = null;
  preference: HandLabel | 'auto' = 'auto';
  neutral: { y: number; scale: number } | null = null;
  calibrating = false;
  progress = 1;
  valid = false;
  value = 0;
  turbo = false;
  gesture = 'NONE';
  confidence = 0;
  lastSeen = 0;
  visibleCount = 0;
  tentative: HandLabel | null = null;
  currentPalm: { x: number; y: number; scale: number } | null = null;

  private fistSince = -1;
  private openSince = -1;
  private previousHand: HandData | null = null;

  beginCalibration(preference: HandLabel | 'auto' = 'auto') {
    this.preference = preference;
    this.selected = preference === 'auto' ? null : preference;
    this.tentative = this.selected;
    this.calibrating = false;
    this.progress = 1;
    this.value = 0;
    this.valid = false;
    this.gesture = 'NONE';
    this.currentPalm = null;
    this.resetTurbo();
  }

  choose(label: HandLabel | 'auto') {
    this.preference = label;
    this.selected = label === 'auto' ? null : label;
    this.tentative = this.selected;
    this.resetTurbo();
  }

  calibrateNow(hands: HandData[]) {
    const picked = this.filterCandidates(hands);
    if (!picked.length) return false;
    this.selected = this.preference === 'auto' ? null : this.preference;
    this.neutral = { y: picked[0].palm.y, scale: picked[0].palm.scale };
    this.calibrating = false;
    this.progress = 1;
    return true;
  }

  allowLateAutoLock() {
    this.calibrating = false;
    this.progress = 1;
    this.value = 0;
    this.resetTurbo();
  }

  private filterCandidates(hands: HandData[], ownerBody?: PlayerZone | null) {
    const list = hands
      .map(h => ({ hand: h, palm: palmCenter(h.landmarks) }))
      .filter((item): item is { hand: HandData; palm: NonNullable<ReturnType<typeof palmCenter>> } => {
        if ((item.hand.handedness !== 'Left' && item.hand.handedness !== 'Right')
          || item.hand.confidence < HAND_CONFIG.confidence
          || !item.palm) return false;
        // Anchor hand detection to the locked player's personal zone so bystanders never trigger Boost!
        if (ownerBody) {
          const maxDx = Math.max(.26, ownerBody.shoulderWidth * 2.25);
          const maxDy = Math.max(.48, ownerBody.shoulderWidth * 3.0);
          if (Math.abs(item.palm.x - ownerBody.x) > maxDx) return false;
          if (Math.abs(item.palm.y - ownerBody.y) > maxDy) return false;
          if (item.palm.scale < ownerBody.shoulderWidth * .13) return false;
        }
        return true;
      });
    this.visibleCount = list.length;
    if (this.preference !== 'auto') {
      return list.filter(c => c.hand.handedness === this.preference);
    }
    return list;
  }

  update(hands: HandData[], now: number, _dt: number, sampleVersion?: number, ownerBody?: PlayerZone | null) {
    this.value = 0; // Hand controls Boost/Turbo only; body drives altitude!
    const candidates = this.filterCandidates(hands, ownerBody);

    if (!candidates.length) {
      const withinBlinkGrace = sampleVersion !== undefined
        && this.lastSeen > 0
        && now - this.lastSeen < HAND_CONFIG.blinkGraceMs;
      if (withinBlinkGrace) return 0;

      this.valid = false;
      this.previousHand = null;
      this.currentPalm = null;
      this.gesture = 'NONE';
      this.confidence = 0;
      this.resetTurbo();
      return 0;
    }

    // Prefer whichever visible hand is currently making a Closed_Fist, else highest/most confident hand.
    const fistCandidate = candidates.find(c =>
      c.hand.gesture === 'Closed_Fist' && c.hand.gestureConfidence >= HAND_CONFIG.gestureConfidence,
    );
    const active = fistCandidate ?? [...candidates].sort((a, b) => a.palm.y - b.palm.y)[0];

    this.valid = true;
    this.lastSeen = now;
    this.previousHand = active.hand;
    this.tentative = active.hand.handedness;
    this.currentPalm = { x: active.palm.x, y: active.palm.y, scale: active.palm.scale };
    this.gesture = active.hand.gesture || 'NONE';
    this.confidence = Math.min(active.hand.confidence, active.palm.confidence);

    const fist = !!fistCandidate;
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
    return 0;
  }

  get selectedHand() { return this.previousHand; }
  clearTurbo() { this.turbo = false; this.fistSince = -1; this.openSince = -1; }
  private resetTurbo() { this.clearTurbo(); }

  reset() {
    this.beginCalibration();
    this.lastSeen = 0;
    this.previousHand = null;
    this.tentative = null;
    this.visibleCount = 0;
    this.neutral = null;
  }
}
