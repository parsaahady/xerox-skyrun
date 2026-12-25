const TICK_TOLERANCE_MS = .05;

/** Models are polled from the animation loop rather than a fixed timer, so cadence is not quantised to a poll period. */
export function modelDue(lastFrame: number, now: number, interval: number, busy: boolean) {
  // A small tolerance avoids skipping a whole frame when a 60 Hz tick lands fractionally before the interval.
  return !busy && now - lastFrame >= interval - TICK_TOLERANCE_MS;
}

/** Keep the sub-interval phase remainder so varying rAF cadence averages out to the requested rate. */
export function carryPhase(lastFrame: number, now: number, interval: number) {
  if (lastFrame <= 0) return now;
  const next = lastFrame + interval;
  if (now < next - TICK_TOLERANCE_MS) return lastFrame;
  const steps = Math.max(0, Math.floor((now - next + TICK_TOLERANCE_MS) / interval));
  return next + steps * interval;
}
