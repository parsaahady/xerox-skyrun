export interface OneEuroParams { tau: number; beta: number; derivativeCutoffHz: number; }
export const ONE_EURO_MAX_CUTOFF_HZ = 40;

const alphaFor = (cutoffHz: number, dt: number) => 1 - Math.exp(-2 * Math.PI * cutoffHz * dt);
const clampDt = (dt: number) => dt > 0 ? Math.min(dt, .25) : 1 / 60;

/** One Euro filter: a low-pass whose cutoff rises with the smoothed input speed. */
export class OneEuroFilter {
  private xPrev = 0; private dxHat = 0; private y = 0; private initialized = false;
  private minCutoffHz = 1; private beta = 0; private dCutoffHz = 1;
  constructor(params?: Partial<OneEuroParams>) { this.configure({ tau: params?.tau ?? .14, beta: params?.beta ?? 0, derivativeCutoffHz: params?.derivativeCutoffHz ?? 1 }); }
  configure({ tau, beta, derivativeCutoffHz }: OneEuroParams) {
    this.minCutoffHz = 1 / (2 * Math.PI * Math.max(.01, tau));
    this.beta = Math.max(0, beta);
    this.dCutoffHz = Math.max(.05, derivativeCutoffHz);
  }
  reset(value = 0) { this.xPrev = value; this.dxHat = 0; this.y = value; this.initialized = true; }
  get value() { return this.y; }
  filter(value: number, rawDt: number) {
    const dt = clampDt(rawDt);
    if (!this.initialized) { this.reset(value); return value; }
    const dx = (value - this.xPrev) / dt;
    this.dxHat += (dx - this.dxHat) * alphaFor(this.dCutoffHz, dt);
    const cutoff = Math.min(ONE_EURO_MAX_CUTOFF_HZ, this.minCutoffHz + this.beta * Math.abs(this.dxHat));
    this.y += (value - this.y) * alphaFor(cutoff, dt);
    this.xPrev = value;
    return this.y;
  }
}

/** Time for a first-order exponential filter (time constant tau) to reach 90% of a step. */
export function firstOrderT90(tau: number) { return tau * Math.log(10); }

/** Time for a cascade of first-order filters in series to reach 90% of a unit step. */
export function cascadeT90(taus: number[], dt = .001, limit = 10) {
  if (!taus.length) return 0;
  const y = new Array<number>(taus.length).fill(0);
  for (let t = dt; t <= limit; t += dt) {
    let input = 1;
    for (let i = 0; i < taus.length; i++) {
      const alpha = 1 - Math.exp(-dt / taus[i]);
      y[i] += (input - y[i]) * alpha;
      input = y[i];
    }
    if (y[y.length - 1] >= .9) return t;
  }
  return limit;
}

function stepT90(params: OneEuroParams, taus: number[], dt: number, limit: number) {
  const filter = new OneEuroFilter(params); filter.reset(0);
  const stages = new Array<number>(taus.length).fill(0);
  for (let t = dt; t <= limit; t += dt) {
    let input = filter.filter(1, dt);
    for (let i = 0; i < taus.length; i++) {
      stages[i] += (input - stages[i]) * (1 - Math.exp(-dt / taus[i]));
      input = stages[i];
    }
    if (input >= .9) return t;
  }
  return limit;
}

/** Simulated 90% step time of a One Euro filter followed by optional first-order stages (60 Hz reference). */
export function oneEuroCascadeT90(params: OneEuroParams, taus: number[] = [], dt = 1 / 60, limit = 4) { return stepT90(params, taus, dt, limit); }
export function oneEuroT90(params: OneEuroParams, dt = 1 / 60, limit = 4) { return stepT90(params, [], dt, limit); }
