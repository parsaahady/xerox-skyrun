const RING_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51, 1567.98];

export class FlightAudio {
  private context: AudioContext | null = null;
  private oscillator: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  master: GainNode | null = null;
  volume = .3;
  muted = false;

  start() {
    if (this.context) {
      void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.context.destination);

      this.filter = this.context.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 280;
      this.filter.Q.value = 1.4;

      this.gain = this.context.createGain();
      this.gain.gain.value = 0;

      this.oscillator = this.context.createOscillator();
      this.oscillator.type = 'triangle';
      this.oscillator.frequency.value = 110;

      this.subOsc = this.context.createOscillator();
      this.subOsc.type = 'sine';
      this.subOsc.frequency.value = 55;

      this.oscillator.connect(this.filter);
      this.subOsc.connect(this.filter);
      this.filter.connect(this.gain);
      this.gain.connect(this.master);
      this.oscillator.start();
      this.subOsc.start();
    } catch {
      /* Audio is optional. */
    }
  }

  update(speed: number, active: boolean, boostLevel = 0) {
    if (!this.context || !this.oscillator || !this.subOsc || !this.gain || !this.filter) return;
    const t = this.context.currentTime;
    const baseFreq = 90 + speed * 4.8 + boostLevel * 28;
    this.oscillator.frequency.setTargetAtTime(baseFreq, t, .09);
    this.subOsc.frequency.setTargetAtTime(baseFreq * .5, t, .09);
    this.filter.frequency.setTargetAtTime(280 + speed * 16 + boostLevel * 380, t, .1);
    this.gain.gain.setTargetAtTime(active ? .022 + speed * .0013 + boostLevel * .011 : 0, t, .14);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = this.muted ? 0 : v;
  }

  setSound(enabled: boolean) {
    this.muted = !enabled;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    return this.muted;
  }

  countdown(go = false) {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const notes = go ? [659.25, 987.77] : [440];
    for (let i = 0; i < notes.length; i++) {
      const o = this.context.createOscillator(), g = this.context.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(notes[i], t + i * .045);
      g.gain.setValueAtTime(go ? .1 : .07, t + i * .045);
      g.gain.exponentialRampToValueAtTime(.001, t + i * .045 + (go ? .32 : .16));
      o.connect(g); g.connect(this.master);
      o.start(t + i * .045); o.stop(t + i * .045 + (go ? .34 : .18));
    }
  }

  chime(ringIndex = 0, perfect = false, gold = false) {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const root = RING_NOTES[Math.max(0, Math.min(RING_NOTES.length - 1, ringIndex))];
    const chord = gold ? [root, root * 1.25, root * 1.5, root * 2] : perfect ? [root, root * 1.25, root * 1.5] : [root, root * 1.25];
    for (let i = 0; i < chord.length; i++) {
      const o = this.context.createOscillator(), g = this.context.createGain();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      const start = t + i * .052;
      o.frequency.setValueAtTime(chord[i], start);
      g.gain.setValueAtTime(gold ? .095 : .085, start);
      g.gain.exponentialRampToValueAtTime(.001, start + (gold ? .5 : .42));
      o.connect(g); g.connect(this.master);
      o.start(start); o.stop(start + .52);
    }
  }

  orb() {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const o = this.context.createOscillator(), g = this.context.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, t);
    o.frequency.exponentialRampToValueAtTime(1320, t + .12);
    g.gain.setValueAtTime(.065, t);
    g.gain.exponentialRampToValueAtTime(.001, t + .18);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + .2);
  }

  turboBoost(overdrive = false) {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const o = this.context.createOscillator(), g = this.context.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(overdrive ? 260 : 190, t);
    o.frequency.exponentialRampToValueAtTime(overdrive ? 760 : 520, t + .24);
    g.gain.setValueAtTime(overdrive ? .085 : .06, t);
    g.gain.exponentialRampToValueAtTime(.001, t + .32);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + .34);
  }

  miss() {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const o = this.context.createOscillator(), g = this.context.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(170, t + .24);
    g.gain.setValueAtTime(.07, t);
    g.gain.exponentialRampToValueAtTime(.001, t + .28);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + .3);
  }

  finish() {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (let i = 0; i < notes.length; i++) {
      const o = this.context.createOscillator(), g = this.context.createGain();
      o.type = 'triangle';
      const start = t + i * .08;
      o.frequency.setValueAtTime(notes[i], start);
      g.gain.setValueAtTime(.095, start);
      g.gain.exponentialRampToValueAtTime(.001, start + .55);
      o.connect(g); g.connect(this.master);
      o.start(start); o.stop(start + .58);
    }
  }
}
