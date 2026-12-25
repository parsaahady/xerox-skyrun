import * as THREE from 'three';
import type { FlightController } from '../drone/FlightController';
import type { Checkpoints } from '../gameplay/Checkpoints';
import type { ScoreTracker } from '../gameplay/RaceState';
import type { SteeringController } from '../hand/Steering';
import { formatRaceTime } from '../gameplay/RaceState';
import { RING_COUNT, altitudeReference } from '../gameplay/RaceCourse';
import { clamp } from '../game/math';

export class HUD {
  private projected = new THREE.Vector3();
  private last: Record<string, string> = {};

  constructor(readonly root: HTMLElement) {}

  update(flight: FlightController, checkpoints: Checkpoints, camera: THREE.Camera, seconds: number, steeringValue = 0, scoring?: ScoreTracker) {
    const liveScore = scoring ? scoring.score : checkpoints.score;
    const ringsHit = scoring ? scoring.rings : checkpoints.collectedCount;
    this.text('score', String(liveScore).padStart(4, '0'));
    this.text('rings', `${String(ringsHit).padStart(2, '0')} / ${RING_COUNT}`);
    this.text('time', formatRaceTime(seconds));

    const mult = scoring ? scoring.multiplier : 1;
    const streak = scoring ? scoring.streak : 0;
    const comboEl = this.root.querySelector<HTMLElement>('#combo');
    this.text('combo', `×${mult.toFixed(mult % 1 ? 2 : 1)}`);
    if (comboEl) comboEl.classList.toggle('hot', streak >= 3);

    this.text('altitude', `${flight.altitude.toFixed(1)} m`);
    this.text('speed', `${flight.speed.toFixed(1)} m/s`);

    const boostPct = flight.settings.unlimitedBoost ? 100 : Math.round(flight.boostEnergy * 100);
    this.text('boost-pct', flight.settings.unlimitedBoost ? '∞' : `${boostPct}%`);
    const boostFill = this.root.querySelector<HTMLElement>('#boost-fill');
    if (boostFill) {
      boostFill.style.width = `${boostPct}%`;
      boostFill.classList.toggle('depleted', flight.boostDepleted);
      boostFill.classList.toggle('overdrive', flight.overdrive);
    }

    const boostLabel = flight.overdrive
      ? 'OVERDRIVE!'
      : flight.turbo
        ? 'TURBO ACTIVATED'
        : flight.boostDepleted
          ? 'RECHARGING'
          : 'BOOST READY';
    this.text('turbo', boostLabel);
    this.root.classList.toggle('turbo-active', flight.turbo || flight.boostLevel > .25);
    this.root.classList.toggle('overdrive-active', flight.overdrive);

    const remaining = checkpoints.remaining;
    const nextGate = remaining ? checkpoints.gates[checkpoints.index] : null;
    const nextPrefix = nextGate?.kind === 'gold'
      ? `★ GOLD RING ${String(checkpoints.index + 1).padStart(2, '0')} ×2`
      : nextGate?.moveAxis
        ? `MOVING RING ${String(checkpoints.index + 1).padStart(2, '0')}`
        : remaining
          ? `NEXT RING ${String(checkpoints.index + 1).padStart(2, '0')}`
          : 'FINAL GATE: FINISH';
    this.text('next-label', nextPrefix);
    this.text('remaining', remaining ? `${remaining} LEFT` : 'SPRINT TO FINISH');

    const target = checkpoints.next;
    const dx = target.x - flight.position.x;
    const targetAlt = target.y - altitudeReference(target.z);
    const dy = targetAlt - flight.altitude;

    let arrow = '✓';
    if (Math.abs(dx) > 2.2 && Math.abs(dy) > 1.0) {
      arrow = dx > 0 ? (dy > 0 ? '↗' : '↘') : (dy > 0 ? '↖' : '↙');
    } else if (Math.abs(dx) > 2.2) {
      arrow = dx > 0 ? '→' : '←';
    } else if (Math.abs(dy) > 1.0) {
      arrow = dy > 0 ? '↑ CLIMB' : '↓ DIVE';
    }
    this.text('guide-arrow', arrow);

    const steerThumb = this.root.querySelector<HTMLElement>('#gauge-steer-thumb');
    if (steerThumb) steerThumb.style.left = `${clamp(50 + steeringValue * 46, 4, 96)}%`;

    const altSpan = Math.max(.1, flight.settings.maxAltitude - flight.settings.minAltitude);
    const altPct = clamp((flight.altitude - flight.settings.minAltitude) / altSpan, 0, 1) * 100;
    const targetPct = clamp((targetAlt - flight.settings.minAltitude) / altSpan, 0, 1) * 100;
    const altThumb = this.root.querySelector<HTMLElement>('#gauge-alt-thumb');
    const altTarget = this.root.querySelector<HTMLElement>('#gauge-alt-target');
    if (altThumb) altThumb.style.left = `${clamp(4 + altPct * .92, 4, 96)}%`;
    if (altTarget) altTarget.style.left = `${clamp(4 + targetPct * .92, 4, 96)}%`;

    this.projected.copy(target);
    this.projected.y += 6.7;
    this.projected.project(camera);
    const main = this.root.querySelector<HTMLElement>('#main-view')!;
    const w = main.clientWidth, h = main.clientHeight;
    const x = (this.projected.x * .5 + .5) * w;
    const y = (-this.projected.y * .5 + .5) * h;
    const marker = this.root.querySelector<HTMLElement>('#target-marker')!;
    marker.style.left = `${Math.max(25, Math.min(w - 25, x))}px`;
    marker.style.top = `${Math.max(115, Math.min(h - 110, y))}px`;
    marker.classList.toggle('visible', this.projected.z < 1 && this.projected.z > -1 && x > 20 && x < w - 20 && y > 105 && y < h - 115);
    marker.classList.toggle('gold', nextGate?.kind === 'gold');
    this.text('target-text', remaining ? `${nextGate?.kind === 'gold' ? '★ ' : ''}RING ${String(checkpoints.index + 1).padStart(2, '0')} · ${targetAlt.toFixed(0)}m` : 'FINISH');
  }

  tracking(controls: SteeringController, flight: FlightController, enabled: boolean) {
    const body = enabled ? controls.bodyValid ? 'TRACKED' : 'LOST' : 'OFFLINE';
    const hand = enabled ? controls.hand.valid ? 'READY' : 'OPEN / IDLE' : 'OFFLINE';
    const v = controls.verticalValue;
    const altitude = !enabled ? 'HOLD'
      : !controls.bodyValid ? 'HOLD / BODY LOST'
      : flight.altitude >= flight.settings.maxAltitude && v > .05 ? 'MAX ALTITUDE'
      : flight.altitude <= flight.settings.minAltitude && v < -.05 ? 'MIN ALTITUDE'
      : v > .05 ? 'CLIMBING'
      : v < -.05 ? 'DESCENDING' : 'HOLD';

    this.status('body-status', body, controls.bodyValid && enabled);
    this.status('hand-status', hand, controls.hand.valid && enabled);
    this.status('altitude-status', altitude, controls.bodyValid && enabled);
    this.status('hud-body', `BODY ${body}`, controls.bodyValid && enabled);
    this.status('hud-hand', `FIST BOOST ${controls.hand.turbo ? 'ON' : hand}`, (controls.hand.valid || controls.hand.turbo) && enabled);
    this.status('hud-altitude', `ALTITUDE ${altitude}`, controls.bodyValid && enabled);
    this.text('hand-confidence', controls.hand.valid ? `${Math.round(controls.hand.confidence * 100)}%` : '—');
    this.text('hand-label', controls.hand.preference === 'auto'
      ? (controls.hand.tentative ? `ANY (${controls.hand.tentative.toUpperCase()})` : 'ANY HAND · FIST')
      : `${controls.hand.preference.toUpperCase()} ONLY`);
    this.text('gesture-status', flight.overdrive ? 'OVERDRIVE!' : controls.hand.turbo ? 'TURBO ACTIVATED' : 'NORMAL SPEED');
    this.root.querySelector('#gesture-status')!.classList.toggle('active', controls.hand.turbo || flight.overdrive);
  }

  private status(id: string, text: string, online: boolean) {
    const el = this.root.querySelector<HTMLElement>(`#${id}`);
    if (!el) return;
    if (this.last[id] !== text) { this.last[id] = text; el.innerHTML = `<i></i> ${text}`; }
    el.classList.toggle('online', online);
  }

  private text(id: string, text: string) {
    if (this.last[id] === text) return;
    this.last[id] = text;
    const el = this.root.querySelector<HTMLElement>(`#${id}`);
    if (el) el.textContent = text;
  }
}
