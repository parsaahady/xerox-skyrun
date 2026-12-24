import * as THREE from 'three';
import type { FlightController } from '../drone/FlightController';
import type { Checkpoints } from '../gameplay/Checkpoints';
import { formatRaceTime } from '../gameplay/RaceState';
import { RING_COUNT } from '../gameplay/RaceCourse';

export class HUD {
  private projected = new THREE.Vector3();
  private last: Record<string, string> = {};
  constructor(readonly root: HTMLElement) {}
  update(flight: FlightController, checkpoints: Checkpoints, camera: THREE.Camera, seconds: number) {
    this.text('score', String(checkpoints.score).padStart(4, '0'));
    this.text('rings', `${String(checkpoints.index).padStart(2, '0')} / ${RING_COUNT}`);
    this.text('time', formatRaceTime(seconds));
    const remaining = checkpoints.remaining;
    this.text('next-label', remaining ? `NEXT CHECKPOINT ${String(checkpoints.index + 1).padStart(2, '0')}` : 'NEXT CHECKPOINT: FINISH');
    this.text('remaining', remaining ? `${remaining} RING${remaining === 1 ? '' : 'S'} LEFT` : 'ALL RINGS COLLECTED');
    const target = checkpoints.next;
    const dx = target.x - flight.position.x;
    this.text('guide-arrow', dx > 2 ? '→' : dx < -2 ? '←' : '↑');
    this.projected.copy(target); this.projected.y += 6.7; this.projected.project(camera);
    const w = this.root.clientWidth, h = this.root.clientHeight, x = (this.projected.x * .5 + .5) * w, y = (-this.projected.y * .5 + .5) * h;
    const marker = this.root.querySelector<HTMLElement>('#target-marker')!;
    marker.style.left = `${Math.max(25, Math.min(w - 25, x))}px`; marker.style.top = `${Math.max(115, Math.min(h - 110, y))}px`;
    marker.classList.toggle('visible', this.projected.z < 1 && this.projected.z > -1 && x > 20 && x < w - 20 && y > 105 && y < h - 115);
    this.text('target-text', remaining ? `RING ${String(checkpoints.index + 1).padStart(2, '0')}` : 'FINISH');
  }
  private text(id: string, text: string) { if (this.last[id] === text) return; this.last[id] = text; const el = this.root.querySelector<HTMLElement>(`#${id}`); if (el) el.textContent = text; }
}
