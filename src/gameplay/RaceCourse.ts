import * as THREE from 'three';
import { riverX, waterY } from '../environment/Terrain';

export const RING_COUNT = 10;
export const FORWARD_SPEED = 8.5; // m/s; automatic forward flight
export const TURBO_SPEED = 13.5; // m/s; ~1.59× boost
export const MIN_ALTITUDE = 3;
export const DEFAULT_ALTITUDE = 6;
export const MAX_ALTITUDE = 10;
export const CLIMB_SPEED = 4.0;
export const DESCENT_SPEED = 3.5;
export const FLIGHT_HEIGHT = DEFAULT_ALTITUDE; // backwards-compatible alias
/** Altitude is measured above the valley reference; the river rises 9 m toward the finish. */
export const altitudeReference = (z: number) => Math.max(0, waterY(z) - 1.3);
export const MAX_LATERAL = 40; // wide safety boundary; decorative scenery is not a collider
export const MAX_LATERAL_SPEED = 7.2; // agile enough to carve river bends even during turbo
export const RING_RADIUS = 5.4;
export const ACCEPT_RADIUS = 5.4; // matches visual glowing ring for fair scoring
export const TARGET_TIME = 24;
export const GOLD_TIME = 19;
export const SILVER_TIME = 25;

/** Curated vertical profile across the 10 rings so hand altitude control is genuinely engaging. */
export const RING_ALTITUDES: readonly number[] = [6.0, 7.3, 8.3, 5.8, 4.5, 6.8, 8.4, 5.0, 7.5, 6.2];
export const FINISH_ALTITUDE = 6.2;

/** A sampled, gently winding valley course with vertical altitude flow. Sampling writes to reused vectors. */
export class RaceCourse {
  readonly samples: THREE.Vector3[] = [];
  readonly distances: number[] = [];
  readonly ringDistances: number[] = [];
  readonly ringAltitudes: number[] = [...RING_ALTITUDES];
  readonly length = 190;
  readonly startZ = 60;

  constructor() {
    for (let i = 0; i < RING_COUNT; i++) {
      this.ringDistances.push(this.length * (.07 + i * .83 / (RING_COUNT - 1)));
    }
    for (let i = 0; i <= 400; i++) {
      const d = i / 400 * this.length;
      const z = this.startZ - d;
      this.samples.push(new THREE.Vector3(riverX(z), altitudeReference(z) + this.altitudeAt(d), z));
      this.distances.push(d);
    }
  }

  /** Smooth cosine interpolation of course target altitude across start -> rings -> finish. */
  altitudeAt(distance: number): number {
    const d = Math.max(0, Math.min(this.length, distance));
    const knotsD = [0, ...this.ringDistances, this.length];
    const knotsA = [DEFAULT_ALTITUDE, ...this.ringAltitudes, FINISH_ALTITUDE];
    for (let i = 0; i < knotsD.length - 1; i++) {
      const d0 = knotsD[i], d1 = knotsD[i + 1];
      if (d <= d1 || i === knotsD.length - 2) {
        const t = d1 > d0 ? Math.max(0, Math.min(1, (d - d0) / (d1 - d0))) : 0;
        const smooth = .5 - .5 * Math.cos(t * Math.PI);
        return knotsA[i] + (knotsA[i + 1] - knotsA[i]) * smooth;
      }
    }
    return DEFAULT_ALTITUDE;
  }

  sample(distance: number, position: THREE.Vector3, tangent?: THREE.Vector3) {
    const d = Math.max(0, Math.min(this.length, distance));
    let lo = 0, hi = this.distances.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.distances[mid] <= d) lo = mid; else hi = mid;
    }
    const span = this.distances[hi] - this.distances[lo];
    const t = span > 0 ? (d - this.distances[lo]) / span : 0;
    position.lerpVectors(this.samples[lo], this.samples[hi], t);
    position.x = riverX(position.z);
    position.y = altitudeReference(position.z) + this.altitudeAt(d);
    if (tangent) tangent.subVectors(this.samples[hi], this.samples[lo]).normalize();
    return position;
  }

  safeAfterRing(index: number) {
    return Math.min(this.length - 10, this.ringDistances[index] + 2.5);
  }
}
