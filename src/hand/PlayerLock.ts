import { bodyCenter } from './Steering';
import type { BodyMetrics } from './Steering';
import { TUNING } from '../game/Tuning';
import type { PosePoint } from './TrackingTypes';

export type PlayerLockState = 'searching' | 'locked' | 'lost';

export interface PlayerLockResult {
  pose: PosePoint[] | null;
  state: PlayerLockState;
  detected: number;
  takeover: boolean;
}

interface Sample {
  x: number;
  y: number;
  shoulderWidth: number;
}

interface Profile extends Sample {
  lastSeen: number;
}

interface Candidate extends Sample {
  since: number;
}

/** Keeps steering on one foreground player and rejects smaller people standing behind. */
export class PlayerLock {
  profile: Profile | null = null;
  state: PlayerLockState = 'searching';
  detected = 0;
  takeovers = 0;
  private candidate: Candidate | null = null;
  private awaitingTakeover = false;
  private lastVersion = -1;

  reset() {
    this.profile = null;
    this.state = 'searching';
    this.detected = 0;
    this.takeovers = 0;
    this.candidate = null;
    this.awaitingTakeover = false;
    this.lastVersion = -1;
  }

  update(poses: PosePoint[][], now: number, poseVersion?: number): PlayerLockResult {
    const config = TUNING.playerLock;
    const isFresh = poseVersion === undefined || poseVersion !== this.lastVersion;
    if (poseVersion !== undefined) this.lastVersion = poseVersion;

    const candidates = poses
      .map(points => ({ points, sample: bodyCenter(points) }))
      .filter((item): item is { points: PosePoint[]; sample: BodyMetrics } => !!item.sample);
    this.detected = candidates.length;
    const result: PlayerLockResult = { pose: null, state: this.state, detected: this.detected, takeover: false };

    if (this.profile) {
      const profile = this.profile;
      const maxDistance = Math.max(config.minPositionTolerance, profile.shoulderWidth * config.positionTolerance);
      let best: { points: PosePoint[]; sample: Sample; score: number } | null = null;
      for (const item of candidates) {
        const ratio = item.sample.shoulderWidth / profile.shoulderWidth;
        if (ratio < config.minScaleRatio || ratio > config.maxScaleRatio) continue;
        if (Math.abs(item.sample.x - profile.x) > maxDistance) continue;
        if (Math.abs(item.sample.y - profile.y) > .42) continue;
        const score = Math.abs(ratio - 1) * 2 + Math.abs(item.sample.x - profile.x) / Math.max(.05, profile.shoulderWidth);
        if (!best || score < best.score) best = { ...item, score };
      }
      if (best) {
        if (isFresh) {
          const alpha = config.profileAlpha;
          profile.x += (best.sample.x - profile.x) * alpha;
          profile.y += (best.sample.y - profile.y) * alpha;
          profile.shoulderWidth += (best.sample.shoulderWidth - profile.shoulderWidth) * alpha;
        }
        profile.lastSeen = now;
        this.candidate = null;
        this.state = 'locked';
        return { pose: best.points, state: 'locked', detected: this.detected, takeover: false };
      }
      if (now - profile.lastSeen < config.lostReleaseMs) {
        this.state = 'lost';
        return { pose: null, state: 'lost', detected: this.detected, takeover: false };
      }
      // The main player has been gone long enough; look for a stable replacement.
      this.profile = null;
      this.awaitingTakeover = true;
      this.candidate = null;
      this.state = 'searching';
    }

    if (!candidates.length) {
      this.candidate = null;
      this.state = 'searching';
      return result;
    }

    const chosen = this.pickInitial(candidates);
    if (!this.awaitingTakeover) {
      this.lock(chosen.sample, chosen.points, now);
      return { pose: chosen.points, state: 'locked', detected: this.detected, takeover: false };
    }

    const previous = this.candidate;
    const tolerance = Math.max(.06, chosen.sample.shoulderWidth * .4);
    const compatible = !!previous
      && Math.abs(chosen.sample.x - previous.x) <= tolerance
      && Math.abs(chosen.sample.y - previous.y) <= .35
      && chosen.sample.shoulderWidth / previous.shoulderWidth >= .7
      && chosen.sample.shoulderWidth / previous.shoulderWidth <= 1.45;
    if (!compatible) this.candidate = { ...chosen.sample, since: now };
    else this.candidate = previous;
    const candidate = this.candidate!;
    if (now - candidate.since >= config.stableMs) {
      const takeover = this.awaitingTakeover;
      this.lock(chosen.sample, chosen.points, now);
      if (takeover) this.takeovers++;
      return { pose: chosen.points, state: 'locked', detected: this.detected, takeover };
    }
    this.state = 'searching';
    return { pose: null, state: 'searching', detected: this.detected, takeover: false };
  }

  private pickInitial(candidates: { points: PosePoint[]; sample: Sample }[]) {
    // Foreground players are larger on camera; break near-ties by closeness to frame centre.
    return [...candidates].sort((a, b) => {
      const widthDiff = b.sample.shoulderWidth - a.sample.shoulderWidth;
      if (Math.abs(widthDiff) > .015) return widthDiff;
      return Math.abs(a.sample.x - .5) - Math.abs(b.sample.x - .5);
    })[0];
  }

  private lock(sample: Sample, points: PosePoint[], now: number) {
    this.profile = { ...sample, lastSeen: now };
    this.candidate = null;
    this.awaitingTakeover = false;
    this.state = 'locked';
    return points;
  }
}
