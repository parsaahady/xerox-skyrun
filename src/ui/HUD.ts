import * as THREE from 'three';
import type { FlightController } from '../drone/FlightController';
import type { Checkpoints } from '../gameplay/Checkpoints';
import type { SteeringController } from '../hand/Steering';
import { formatRaceTime } from '../gameplay/RaceState';
import { RING_COUNT } from '../gameplay/RaceCourse';

export class HUD {
  private projected = new THREE.Vector3(); private last: Record<string, string> = {};
  constructor(readonly root: HTMLElement) {}
  update(flight: FlightController, checkpoints: Checkpoints, camera: THREE.Camera, seconds: number) {
    this.text('score', String(checkpoints.score).padStart(4, '0')); this.text('rings', `${String(checkpoints.index).padStart(2, '0')} / ${RING_COUNT}`); this.text('time', formatRaceTime(seconds));
    this.text('altitude', `${flight.altitude.toFixed(1)} m`); this.text('speed', `${flight.speed.toFixed(1)} m/s`); this.text('turbo', flight.turbo ? 'TURBO ACTIVATED' : 'NORMAL SPEED'); this.root.classList.toggle('turbo-active', flight.turbo);
    const remaining = checkpoints.remaining; this.text('next-label', remaining ? `NEXT CHECKPOINT ${String(checkpoints.index + 1).padStart(2, '0')}` : 'NEXT CHECKPOINT: FINISH'); this.text('remaining', remaining ? `${remaining} RING${remaining === 1 ? '' : 'S'} LEFT` : 'ALL RINGS COLLECTED');
    const target = checkpoints.next, dx = target.x - flight.position.x; this.text('guide-arrow', dx > 2 ? '→' : dx < -2 ? '←' : '↑'); this.projected.copy(target); this.projected.y += 6.7; this.projected.project(camera);
    const main = this.root.querySelector<HTMLElement>('#main-view')!, w = main.clientWidth, h = main.clientHeight, x = (this.projected.x * .5 + .5) * w, y = (-this.projected.y * .5 + .5) * h;
    const marker = this.root.querySelector<HTMLElement>('#target-marker')!; marker.style.left = `${Math.max(25, Math.min(w - 25, x))}px`; marker.style.top = `${Math.max(115, Math.min(h - 110, y))}px`; marker.classList.toggle('visible', this.projected.z < 1 && this.projected.z > -1 && x > 20 && x < w - 20 && y > 105 && y < h - 115); this.text('target-text', remaining ? `RING ${String(checkpoints.index + 1).padStart(2, '0')}` : 'FINISH');
  }
  tracking(controls: SteeringController, flight: FlightController, enabled: boolean) {
    const body = enabled ? controls.bodyValid ? 'TRACKED' : 'LOST' : 'OFFLINE', hand = enabled ? controls.hand.valid ? 'TRACKED' : 'LOST' : 'OFFLINE';
    const altitude = !enabled ? 'HOLD' : !controls.hand.valid ? 'HOLD / HAND LOST' : flight.altitude >= flight.settings.maxAltitude && controls.hand.value > .05 ? 'MAX ALTITUDE' : flight.altitude <= flight.settings.minAltitude && controls.hand.value < -.05 ? 'MIN ALTITUDE' : controls.hand.value > .05 ? 'CLIMBING' : controls.hand.value < -.05 ? 'DESCENDING' : 'HOLD';
    this.status('body-status', body, controls.bodyValid && enabled); this.status('hand-status', hand, controls.hand.valid && enabled); this.status('altitude-status', altitude, controls.hand.valid && enabled); this.status('hud-body', `BODY ${body}`, controls.bodyValid && enabled); this.status('hud-hand', `HAND ${hand}`, controls.hand.valid && enabled); this.status('hud-altitude', `ALTITUDE ${altitude}`, controls.hand.valid && enabled);
    this.text('hand-confidence', controls.hand.valid ? `${Math.round(controls.hand.confidence * 100)}%` : '—'); this.text('hand-label', controls.hand.selected ? `${controls.hand.selected.toUpperCase()} / LOCKED` : 'AUTO / NOT LOCKED'); this.text('gesture-status', controls.hand.turbo ? 'TURBO ACTIVATED' : 'NORMAL SPEED'); this.root.querySelector('#gesture-status')!.classList.toggle('active', controls.hand.turbo);
  }
  private status(id: string, text: string, online: boolean) { const el = this.root.querySelector<HTMLElement>(`#${id}`); if (!el) return; if (this.last[id] !== text) { this.last[id] = text; el.innerHTML = `<i></i> ${text}`; } el.classList.toggle('online', online); }
  private text(id: string, text: string) { if (this.last[id] === text) return; this.last[id] = text; const el = this.root.querySelector<HTMLElement>(`#${id}`); if (el) el.textContent = text; }
}
