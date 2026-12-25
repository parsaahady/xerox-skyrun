import * as THREE from 'three';
import { riverX, waterY } from '../environment/Terrain';
import type { RingKind } from './RingGate';

export const RING_COUNT = 10;
export const FORWARD_SPEED = 8.5; // m/s; automatic forward flight
export const TURBO_SPEED = 15.0; // m/s; strong exhilarating fist boost (~1.76×)
export const MIN_ALTITUDE = 3;
export const DEFAULT_ALTITUDE = 6;
export const MAX_ALTITUDE = 10;
export const CLIMB_SPEED = 4.0;
export const DESCENT_SPEED = 3.5;
export const FLIGHT_HEIGHT = DEFAULT_ALTITUDE; // backwards-compatible alias
/** Altitude is measured above the valley reference; the river rises 9 m toward the finish. */
export const altitudeReference = (z: number) => Math.max(0, waterY(z) - 1.3);
export const MAX_LATERAL = 40; // wide safety boundary; decorative scenery is not a collider
export const MAX_LATERAL_SPEED = 7.2;
export const RING_RADIUS = 5.4;
export const ACCEPT_RADIUS = 5.4; // matches visual glowing ring for fair scoring
export const TARGET_TIME = 24;
export const GOLD_TIME = 18;
export const SILVER_TIME = 24;

export interface RingSpec {
  altitude: number;
  kind: RingKind;
  moveAxis: 'x' | 'y' | null;
  moveAmp: number;
  moveSpeed: number;
  movePhase: number;
}

/** Curated vertical & dynamic profile across the 10 rings (Gold 2× bonus rings at #4 & #8; moving rings at #6, #7 & #9). */
export const RING_SPECS: readonly RingSpec[] = [
  { altitude: 6.0, kind: 'normal', moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 7.3, kind: 'normal', moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 8.3, kind: 'normal', moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 5.8, kind: 'gold',   moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 4.5, kind: 'normal', moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 6.8, kind: 'normal', moveAxis: 'x',  moveAmp: 2.3, moveSpeed: 1.05, movePhase: .4 },
  { altitude: 8.0, kind: 'normal', moveAxis: 'y',  moveAmp: 1.0, moveSpeed: 1.2,  movePhase: 1.5 },
  { altitude: 5.0, kind: 'gold',   moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
  { altitude: 7.4, kind: 'normal', moveAxis: 'x',  moveAmp: 2.5, moveSpeed: 1.2,  movePhase: 2.6 },
  { altitude: 6.2, kind: 'normal', moveAxis: null, moveAmp: 0, moveSpeed: 0, movePhase: 0 },
];

export const RING_ALTITUDES: readonly number[] = RING_SPECS.map(s => s.altitude);
export const FINISH_ALTITUDE = 6.2;

/** A sampled, gently winding valley course with vertical altitude flow and bonus energy orb lines. */
export class RaceCourse {
  readonly samples: THREE.Vector3[] = [];
  readonly distances: number[] = [];
  readonly ringDistances: number[] = [];
  readonly ringAltitudes: number[] = [...RING_ALTITUDES];
  readonly ringSpecs: readonly RingSpec[] = RING_SPECS;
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

  /** 8 Energy Orbs floating on fun risk/reward racing lines between rings. */
  orbPositions(): THREE.Vector3[] {
    const offsets: readonly [number, number, number][] = [
      [0, .5, 1.8],
      [1, .5, -2.0],
      [2, .5, 2.2],
      [3, .5, -1.6],
      [4, .5, 2.0],
      [5, .5, -2.2],
      [7, .5, 1.8],
      [8, .5, -1.5],
    ];
    return offsets.map(([ringIdx, frac, latOffset]) => {
      const d0 = this.ringDistances[ringIdx];
      const d1 = this.ringDistances[ringIdx + 1] ?? this.length;
      const pos = this.sample(d0 + (d1 - d0) * frac, new THREE.Vector3());
      pos.x += latOffset;
      return pos;
    });
  }

  safeAfterRing(index: number) {
    return Math.min(this.length - 10, this.ringDistances[index] + 2.5);
  }
}
