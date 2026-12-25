import * as THREE from 'three';
import { riverX, waterY } from '../environment/Terrain';

export const RING_COUNT = 10;
export const FORWARD_SPEED = 8; // m/s; automatic forward flight
export const TURBO_SPEED = 12; // m/s; 1.5× normal by default
export const MIN_ALTITUDE = 3;
export const DEFAULT_ALTITUDE = 6;
export const MAX_ALTITUDE = 10;
export const CLIMB_SPEED = 2.5;
export const DESCENT_SPEED = 2;
export const FLIGHT_HEIGHT = DEFAULT_ALTITUDE; // backwards-compatible alias
/** Altitude is measured above the valley reference; the river rises 9 m toward the finish. */
export const altitudeReference = (z: number) => Math.max(0, waterY(z) - 1.3);
export const MAX_LATERAL = 40; // wide safety boundary; decorative scenery is not a collider
export const MAX_LATERAL_SPEED = 3.8;
export const RING_RADIUS = 5.4;
export const ACCEPT_RADIUS = 4.3;
export const TARGET_TIME = 90;
export const GOLD_TIME = TARGET_TIME;
export const SILVER_TIME = TARGET_TIME * 1.25;

/** A sampled, gently winding valley course. Sampling writes to reused vectors. */
export class RaceCourse {
  readonly samples: THREE.Vector3[] = [];
  readonly distances: number[] = [];
  readonly ringDistances: number[] = [];
  readonly length = 190;
  readonly startZ = 60;
  constructor() {
    for (let i = 0; i <= 400; i++) {
      const z = this.startZ - i / 400 * this.length;
      this.samples.push(new THREE.Vector3(riverX(z), altitudeReference(z) + DEFAULT_ALTITUDE, z));
      this.distances.push(i / 400 * this.length);
    }
    for (let i = 0; i < RING_COUNT; i++) this.ringDistances.push(this.length * (.07 + i * .83 / (RING_COUNT - 1)));
  }
  sample(distance: number, position: THREE.Vector3, tangent?: THREE.Vector3) {
    const d = Math.max(0, Math.min(this.length, distance));
    let lo = 0, hi = this.distances.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.distances[mid] <= d) lo = mid; else hi = mid; }
    const span = this.distances[hi] - this.distances[lo];
    const t = span > 0 ? (d - this.distances[lo]) / span : 0;
    position.lerpVectors(this.samples[lo], this.samples[hi], t);
    position.x = riverX(position.z); position.y = altitudeReference(position.z) + DEFAULT_ALTITUDE;
    if (tangent) tangent.subVectors(this.samples[hi], this.samples[lo]).normalize();
    return position;
  }
  safeAfterRing(index: number) { return Math.min(this.length - 8, this.ringDistances[index] + 3); }
}
