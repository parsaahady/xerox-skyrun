import { clamp } from '../game/math';
import { OneEuroFilter } from '../game/Smoothing';
import { TUNING } from '../game/Tuning';
import { SENSITIVITY_GAIN } from './TrackingTypes';
import type { HandData, HandLabel, PosePoint, Sensitivity } from './TrackingTypes';

export const HAND_CONFIG = { ...TUNING.input.hand };

/** Hand landmarks do not always populate visibility; handedness confidence is then the fallback. */
function reliable(p?: PosePoint) { return !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.presence === undefined || p.presence >= .25) && (p.visibility === undefined || p.visibility === 0 || p.visibility >= .25); }
export function palmCenter(points: PosePoint[]): { x: number; y: number; scale: number; confidence: number } | null {
  const wrist = points[0];
  if (!reliable(wrist)) return null;
  const knuckles = [5, 9, 13, 17].map(i => points[i]).filter(reliable);
  if (knuckles.length < 2) return null;
  const middle = reliable(points[9]) ? points[9] : knuckles[0];
  const scale = Math.max(.045, Math.hypot(middle.x - wrist.x, middle.y - wrist.y));
  const confidence = [wrist, ...knuckles].map(p => p.presence ?? (p.visibility && p.visibility > 0 ? p.visibility : 1));
  return { x: (wrist.x + knuckles.reduce((sum, p) => sum + p.x, 0) / knuckles.length) / 2, y: (wrist.y + knuckles.reduce((sum, p) => sum + p.y, 0) / knuckles.length) / 2, scale, confidence: confidence.reduce((sum, v) => sum + v, 0) / confidence.length };
}
export function normalizedAltitude(current: number, neutral: number, scale: number, sensitivity: Sensitivity = 'medium') {
  const delta = (neutral - current) / Math.max(.045, scale);
  const magnitude = Math.abs(delta);
  if (magnitude <= HAND_CONFIG.deadZone + 1e-9) return 0;
  if (magnitude >= HAND_CONFIG.deadZone + (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) / SENSITIVITY_GAIN[sensitivity] - 1e-9) return Math.sign(delta);
  return clamp(Math.sign(delta) * (magnitude - HAND_CONFIG.deadZone) / (HAND_CONFIG.maxMovement - HAND_CONFIG.deadZone) * SENSITIVITY_GAIN[sensitivity], -1, 1);
}

export class HandController {
  sensitivity: Sensitivity = 'medium'; smoothing = HAND_CONFIG.smoothing;
  selected: HandLabel | null = null; preference: HandLabel | 'auto' = 'auto';
  neutral: { y: number; scale: number } | null = null;
  calibrating = false; progress = 0; valid = false; value = 0; turbo = false; gesture = 'NONE'; confidence = 0; lastSeen = 0;
  private samples: { y: number; scale: number }[] = []; private started = -1; private fistSince = -1; private openSince = -1; private previousHand: HandData | null = null;
  private handFilter = new OneEuroFilter({ tau: this.smoothing, beta: TUNING.input.oneEuro.handBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz });
  private configureHandFilter() { this.handFilter.configure({ tau: this.smoothing, beta: TUNING.input.oneEuro.handBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz }); }
  beginCalibration(preference: HandLabel | 'auto' = 'auto') { this.preference = preference; this.selected = null; this.neutral = null; this.calibrating = true; this.progress = 0; this.samples = []; this.started = -1; this.value = 0; this.valid = false; this.gesture = 'NONE'; this.handFilter.reset(0); this.resetTurbo(); }
  choose(label: HandLabel | 'auto') { this.preference = label; this.selected = label === 'auto' ? null : label; this.neutral = null; this.samples = []; this.started = -1; this.progress = 0; this.calibrating = true; this.handFilter.reset(0); this.resetTurbo(); }
  calibrateNow(hands: HandData[]) { const hand = this.select(hands); const p = hand ? palmCenter(hand.landmarks) : null; if (!hand || !p) return false; this.neutral = { y: p.y, scale: p.scale }; this.calibrating = false; this.progress = 1; this.value = 0; this.handFilter.reset(0); return true; }
  private select(hands: HandData[]) {
    const candidates = hands.filter(h => (h.handedness === 'Left' || h.handedness === 'Right') && h.confidence >= HAND_CONFIG.confidence && !!palmCenter(h.landmarks));
    if (this.selected) return candidates.find(h => h.handedness === this.selected) ?? null;
    if (this.preference !== 'auto') { const preferred = candidates.find(h => h.handedness === this.preference); if (preferred) this.selected = preferred.handedness; return preferred ?? null; }
    if (candidates.length === 1) { this.selected = candidates[0].handedness; return candidates[0]; }
    return null;
  }
  update(hands: HandData[], now: number, dt: number) {
    const hand = this.select(hands);
    const p = hand ? palmCenter(hand.landmarks) : null;
    this.valid = !!hand && !!p;
    if (hand && p) { this.lastSeen = now; this.previousHand = hand; this.gesture = hand.gesture || 'NONE'; this.confidence = Math.min(hand.confidence, p.confidence); }
    else { this.previousHand = null; this.gesture = 'NONE'; this.confidence = 0; this.value = 0; this.handFilter.reset(0); this.resetTurbo(); if (this.calibrating) { this.started = -1; this.samples = []; this.progress = 0; } return 0; }
    if (this.calibrating) {
      if (this.samples.length && Math.abs(p.y - this.samples[this.samples.length - 1].y) > .025) { this.started = -1; this.samples = []; this.progress = 0; }
      if (this.started < 0) this.started = now;
      this.samples.push({ y: p.y, scale: p.scale });
      this.progress = clamp((now - this.started) / HAND_CONFIG.neutralMs, 0, 1);
      if (this.progress >= 1) { const n = this.samples.length; this.neutral = { y: this.samples.reduce((s, v) => s + v.y, 0) / n, scale: this.samples.reduce((s, v) => s + v.scale, 0) / n }; this.calibrating = false; this.handFilter.reset(0); }
      this.value = 0; this.resetTurbo(); return 0;
    }
    if (!this.neutral) { this.handFilter.reset(0); return 0; }
    const target = normalizedAltitude(p.y, this.neutral.y, this.neutral.scale, this.sensitivity);
    this.configureHandFilter(); this.value = this.handFilter.filter(target, dt);
    if (Math.abs(this.value) < .005) this.value = 0;
    const fist = hand.gesture === 'Closed_Fist' && hand.gestureConfidence >= HAND_CONFIG.gestureConfidence;
    if (fist) { if (this.fistSince < 0) this.fistSince = now; this.openSince = -1; if (now - this.fistSince >= HAND_CONFIG.fistOnMs) this.turbo = true; }
    else { this.fistSince = -1; if (this.turbo) { if (this.openSince < 0) this.openSince = now; if (now - this.openSince >= HAND_CONFIG.fistOffMs) this.turbo = false; } else this.openSince = -1; }
    return this.value;
  }
  get selectedHand() { return this.previousHand; }
  clearTurbo() { this.turbo = false; this.fistSince = -1; this.openSince = -1; }
  private resetTurbo() { this.clearTurbo(); }
  reset() { this.beginCalibration(); this.calibrating = false; this.progress = 0; this.lastSeen = 0; this.previousHand = null; }
}
