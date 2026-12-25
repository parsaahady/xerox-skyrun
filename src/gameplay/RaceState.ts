import { GOLD_TIME, SILVER_TIME, TARGET_TIME } from './RaceCourse';

export interface RaceResult {
  ringScore: number;
  timeBonus: number;
  finalScore: number;
  time: number;
  rings: number;
  rating: 'GOLD' | 'SILVER' | 'BRONZE';
}

export function calculateScore(rings: number, actualTime: number, targetTime = TARGET_TIME): RaceResult {
  const ringScore = rings * 100;
  const timeBonus = Math.min(300, Math.max(0, Math.floor((targetTime - actualTime) * 30)));
  const goldLimit = targetTime === TARGET_TIME ? GOLD_TIME : targetTime;
  const silverLimit = targetTime === TARGET_TIME ? SILVER_TIME : targetTime * 1.25;
  return {
    ringScore,
    timeBonus,
    finalScore: ringScore + timeBonus,
    time: actualTime,
    rings,
    rating: actualTime <= goldLimit ? 'GOLD' : actualTime <= silverLimit ? 'SILVER' : 'BRONZE',
  };
}

export function formatRaceTime(seconds: number) {
  const cs = Math.max(0, Math.floor(seconds * 100));
  const m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60, hundredths = cs % 100;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class RaceTimer {
  private startAt: number | null = null;
  private finishAt: number | null = null;
  private pausedAt: number | null = null;
  private pausedMs = 0;
  constructor(private now: () => number = () => performance.now()) {}
  reset() { this.startAt = null; this.finishAt = null; this.pausedAt = null; this.pausedMs = 0; }
  start() { this.startAt = this.now(); this.finishAt = null; this.pausedAt = null; this.pausedMs = 0; }
  pause() { if (this.running && this.pausedAt === null) this.pausedAt = this.now(); }
  resume() { if (this.pausedAt !== null) { this.pausedMs += this.now() - this.pausedAt; this.pausedAt = null; } }
  stop() { if (this.startAt !== null && this.finishAt === null) this.finishAt = this.pausedAt ?? this.now(); }
  get elapsed() { return this.startAt === null ? 0 : Math.max(0, ((this.finishAt ?? this.pausedAt ?? this.now()) - this.startAt - this.pausedMs) / 1000); }
  get running() { return this.startAt !== null && this.finishAt === null; }
}
