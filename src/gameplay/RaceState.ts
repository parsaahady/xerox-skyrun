import { GOLD_TIME, RING_COUNT, SILVER_TIME, TARGET_TIME } from './RaceCourse';

export type RingGrade = 'PERFECT' | 'GREAT' | 'GOOD';
export type RankGrade = 'S+' | 'S' | 'A' | 'B' | 'C';

export interface RingScoreEvent {
  grade: RingGrade;
  base: number;
  precisionBonus: number;
  goldBonus: number;
  comboBonus: number;
  turboBonus: number;
  total: number;
  streak: number;
  multiplier: number;
  boostRefill: number;
}

export interface RaceResult {
  ringScore: number;
  precisionBonus: number;
  comboBonus: number;
  goldBonus: number;
  turboBonus: number;
  orbScore: number;
  cleanRunBonus: number;
  timeBonus: number;
  finalScore: number;
  time: number;
  rings: number;
  perfects: number;
  greats: number;
  goods: number;
  misses: number;
  maxStreak: number;
  turboRings: number;
  orbs: number;
  accuracy: number;
  peakSpeed: number;
  rating: 'GOLD' | 'SILVER' | 'BRONZE';
  grade: RankGrade;
  isPersonalBest?: boolean;
}

export interface LeaderboardEntry {
  name: string;
  score: number;
  time: number;
  rings: number;
  perfects: number;
  grade: RankGrade;
  date: number;
}

const LEADERBOARD_KEY = 'xerox-skyrun-leaderboard';

export function gradeRingOffset(offset: number, radius: number): RingGrade {
  const ratio = radius > 0 ? offset / radius : 1;
  if (ratio <= .36) return 'PERFECT';
  if (ratio <= .68) return 'GREAT';
  return 'GOOD';
}

export function comboMultiplier(streak: number): number {
  if (streak <= 1) return 1;
  if (streak === 2) return 1.25;
  if (streak === 3) return 1.5;
  if (streak === 4) return 1.75;
  if (streak === 5) return 2;
  if (streak === 6) return 2.5;
  return 3;
}

export function computeRankGrade(score: number, rings: number, misses: number): RankGrade {
  if (rings === RING_COUNT && misses === 0 && score >= 2800) return 'S+';
  if (rings >= 9 && score >= 2200) return 'S';
  if (rings >= 8 && score >= 1600) return 'A';
  if (rings >= 6 && score >= 1000) return 'B';
  return 'C';
}

/** Tracks detailed arcade scoring, streaks, ring precision, turbo bonuses and orbs during a run. */
export class ScoreTracker {
  ringBase = 0;
  precisionBonus = 0;
  comboBonus = 0;
  goldBonus = 0;
  turboBonus = 0;
  orbScore = 0;

  rings = 0;
  perfects = 0;
  greats = 0;
  goods = 0;
  misses = 0;
  recoveries = 0;
  turboRings = 0;
  goldRings = 0;
  orbs = 0;
  streak = 0;
  maxStreak = 0;
  multiplier = 1;

  private accuracySum = 0;

  reset() {
    this.ringBase = 0;
    this.precisionBonus = 0;
    this.comboBonus = 0;
    this.goldBonus = 0;
    this.turboBonus = 0;
    this.orbScore = 0;
    this.rings = 0;
    this.perfects = 0;
    this.greats = 0;
    this.goods = 0;
    this.misses = 0;
    this.recoveries = 0;
    this.turboRings = 0;
    this.goldRings = 0;
    this.orbs = 0;
    this.streak = 0;
    this.maxStreak = 0;
    this.multiplier = 1;
    this.accuracySum = 0;
  }

  recordRing(grade: RingGrade, isGold: boolean, isTurbo: boolean, accuracy01: number): RingScoreEvent {
    this.rings++;
    this.streak++;
    this.maxStreak = Math.max(this.maxStreak, this.streak);
    this.multiplier = comboMultiplier(this.streak);
    this.accuracySum += Math.max(0, Math.min(1, accuracy01));

    const base = 100;
    const prec = grade === 'PERFECT' ? 50 : grade === 'GREAT' ? 20 : 0;
    if (grade === 'PERFECT') this.perfects++;
    else if (grade === 'GREAT') this.greats++;
    else this.goods++;

    const gold = isGold ? base + prec : 0; // Gold ring doubles ring + precision base!
    if (isGold) this.goldRings++;

    const rawBeforeCombo = base + prec + gold;
    const combo = Math.round(rawBeforeCombo * (this.multiplier - 1));
    const turbo = isTurbo ? 50 : 0;
    if (isTurbo) this.turboRings++;

    this.ringBase += base;
    this.precisionBonus += prec;
    this.goldBonus += gold;
    this.comboBonus += combo;
    this.turboBonus += turbo;

    const boostRefill = isGold ? 1.0 : grade === 'PERFECT' ? .45 : grade === 'GREAT' ? .3 : .22;
    return {
      grade,
      base,
      precisionBonus: prec,
      goldBonus: gold,
      comboBonus: combo,
      turboBonus: turbo,
      total: rawBeforeCombo + combo + turbo,
      streak: this.streak,
      multiplier: this.multiplier,
      boostRefill,
    };
  }

  recordOrb(): { points: number; boostRefill: number } {
    this.orbs++;
    const points = 35;
    this.orbScore += points;
    return { points, boostRefill: .18 };
  }

  recordMiss() {
    this.misses++;
    this.streak = 0;
    this.multiplier = 1;
  }

  recordRecovery() {
    this.recoveries++;
    this.streak = 0;
    this.multiplier = 1;
  }

  get score() {
    return this.ringBase + this.precisionBonus + this.goldBonus + this.comboBonus + this.turboBonus + this.orbScore;
  }

  get accuracy() {
    return this.rings > 0 ? Math.round((this.accuracySum / this.rings) * 100) : 0;
  }

  finalize(actualTime: number, peakSpeed = 0, targetTime = TARGET_TIME): RaceResult {
    const timeBonus = Math.min(400, Math.max(0, Math.floor((targetTime - actualTime) * 40)));
    const cleanRunBonus = this.rings === RING_COUNT && this.misses === 0 && this.recoveries === 0 ? 300 : 0;
    const finalScore = this.score + cleanRunBonus + timeBonus;
    const goldLimit = targetTime === TARGET_TIME ? GOLD_TIME : targetTime;
    const silverLimit = targetTime === TARGET_TIME ? SILVER_TIME : targetTime * 1.25;
    const rating: RaceResult['rating'] = actualTime <= goldLimit && this.rings >= 8
      ? 'GOLD'
      : actualTime <= silverLimit && this.rings >= 5
        ? 'SILVER'
        : 'BRONZE';
    const grade = computeRankGrade(finalScore, this.rings, this.misses + this.recoveries);

    return {
      ringScore: this.ringBase,
      precisionBonus: this.precisionBonus,
      comboBonus: this.comboBonus,
      goldBonus: this.goldBonus,
      turboBonus: this.turboBonus,
      orbScore: this.orbScore,
      cleanRunBonus,
      timeBonus,
      finalScore,
      time: actualTime,
      rings: this.rings,
      perfects: this.perfects,
      greats: this.greats,
      goods: this.goods,
      misses: this.misses,
      maxStreak: this.maxStreak,
      turboRings: this.turboRings,
      orbs: this.orbs,
      accuracy: this.accuracy,
      peakSpeed,
      rating,
      grade,
    };
  }
}

/** Backwards-compatible quick score calculator for simple scenarios & tests. */
export function calculateScore(rings: number, actualTime: number, targetTime = TARGET_TIME): RaceResult {
  const ringScore = rings * 100;
  const timeBonus = Math.min(400, Math.max(0, Math.floor((targetTime - actualTime) * 40)));
  const finalScore = ringScore + timeBonus;
  const goldLimit = targetTime === TARGET_TIME ? GOLD_TIME : targetTime;
  const silverLimit = targetTime === TARGET_TIME ? SILVER_TIME : targetTime * 1.25;
  const rating: RaceResult['rating'] = actualTime <= goldLimit ? 'GOLD' : actualTime <= silverLimit ? 'SILVER' : 'BRONZE';
  return {
    ringScore,
    precisionBonus: 0,
    comboBonus: 0,
    goldBonus: 0,
    turboBonus: 0,
    orbScore: 0,
    cleanRunBonus: 0,
    timeBonus,
    finalScore,
    time: actualTime,
    rings,
    perfects: 0,
    greats: 0,
    goods: rings,
    misses: Math.max(0, RING_COUNT - rings),
    maxStreak: rings,
    turboRings: 0,
    orbs: 0,
    accuracy: rings > 0 ? 100 : 0,
    peakSpeed: 0,
    rating,
    grade: computeRankGrade(finalScore, rings, Math.max(0, RING_COUNT - rings)),
  };
}

export function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LEADERBOARD_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((e): e is LeaderboardEntry => e && typeof e.name === 'string' && typeof e.score === 'number' && typeof e.time === 'number')
      .slice(0, 10);
  } catch {
    return [];
  }
}

export function saveLeaderboardEntry(name: string, result: RaceResult): LeaderboardEntry[] {
  const cleanName = name.trim().slice(0, 18) || 'PILOT';
  const entry: LeaderboardEntry = {
    name: cleanName,
    score: result.finalScore,
    time: result.time,
    rings: result.rings,
    perfects: result.perfects,
    grade: result.grade,
    date: Date.now(),
  };
  const list = [...loadLeaderboard(), entry]
    .sort((a, b) => b.score - a.score || a.time - b.time)
    .slice(0, 10);
  try {
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(list));
  } catch {
    /* Storage optional */
  }
  return list;
}

export function isNewPersonalBest(score: number): boolean {
  const list = loadLeaderboard();
  return score > 0 && (!list.length || score > list[0].score);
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
