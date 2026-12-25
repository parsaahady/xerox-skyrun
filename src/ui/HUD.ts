import * as THREE from 'three';
import type { FlightController } from '../drone/FlightController';
import type { Checkpoints } from '../gameplay/Checkpoints';
import type { SteeringController } from '../hand/Steering';
import { formatRaceTime } from '../gameplay/RaceState';
import { RING_COUNT, altitudeReference } from '../gameplay/RaceCourse';
import { clamp } from '../game/math';

export class HUD {
  private projected = new THREE.Vector3();
  private last: Record<string, string> = {};

  constructor(readonly root: HTMLElement) {}

  update(flight: FlightController, checkpoints: Checkpoints, camera: THREE.Camera, seconds: number, steeringValue = 0) {
    this.text('score', String(checkpoints.score).padStart(4, '0'));
    this.text('rings', `${String(checkpoints.index).padStart(2, '0')} / ${RING_COUNT}`);
    this.text('time', formatRaceTime(seconds));
    this.text('altitude', `${flight.altitude.toFixed(1)} m`);
    this.text('speed', `${flight.speed.toFixed(1)} m/s`);
    this.text('turbo', flight.turbo ? 'TURBO ACTIVATED' : 'NORMAL SPEED');
    this.root.classList.toggle('turbo-active', flight.turbo);

    const remaining = checkpoints.remaining;
    this.text('next-label', remaining ? `NEXT RING ${String(checkpoints.index + 1).padStart(2, '0')}` : 'FINAL GATE: FINISH');
    this.text('remaining', remaining ? `${remaining} RING${remaining === 1 ? '' : 'S'} LEFT` : 'ALL RINGS COLLECTED');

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

    // Live steering & altitude ladder gauges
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
    this.text('target-text', remaining ? `RING ${String(checkpoints.index + 1).padStart(2, '0')} · ${targetAlt.toFixed(0)}m` : 'FINISH');
  }

  tracking(controls: SteeringController, flight: FlightController, enabled: boolean) {
    const body = enabled ? controls.bodyValid ? 'TRACKED' : 'LOST' : 'OFFLINE';
    const hand = enabled ? controls.hand.valid ? 'TRACKED' : 'LOST' : 'OFFLINE';
    const altitude = !enabled ? 'HOLD'
      : !controls.hand.valid ? 'HOLD / HAND LOST'
      : flight.altitude >= flight.settings.maxAltitude && controls.hand.value > .05 ? 'MAX ALTITUDE'
      : flight.altitude <= flight.settings.minAltitude && controls.hand.value < -.05 ? 'MIN ALTITUDE'
      : controls.hand.value > .05 ? 'CLIMBING'
      : controls.hand.value < -.05 ? 'DESCENDING' : 'HOLD';

    this.status('body-status', body, controls.bodyValid && enabled);
    this.status('hand-status', hand, controls.hand.valid && enabled);
    this.status('altitude-status', altitude, controls.hand.valid && enabled);
    this.status('hud-body', `BODY ${body}`, controls.bodyValid && enabled);
    this.status('hud-hand', `HAND ${hand}`, controls.hand.valid && enabled);
    this.status('hud-altitude', `ALTITUDE ${altitude}`, controls.hand.valid && enabled);
    this.text('hand-confidence', controls.hand.valid ? `${Math.round(controls.hand.confidence * 100)}%` : '—');
    this.text('hand-label', controls.hand.selected
      ? `${controls.hand.selected.toUpperCase()} / LOCKED`
      : controls.hand.tentative
        ? `${controls.hand.tentative.toUpperCase()} / AUTO`
        : 'AUTO / NOT LOCKED');
    this.text('gesture-status', controls.hand.turbo ? 'TURBO ACTIVATED' : 'NORMAL SPEED');
    this.root.querySelector('#gesture-status')!.classList.toggle('active', controls.hand.turbo);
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
