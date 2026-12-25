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

  update(speed: number, active: boolean, turbo = false) {
    if (!this.context || !this.oscillator || !this.subOsc || !this.gain || !this.filter) return;
    const t = this.context.currentTime;
    const baseFreq = 92 + speed * 4.5 + (turbo ? 24 : 0);
    this.oscillator.frequency.setTargetAtTime(baseFreq, t, .1);
    this.subOsc.frequency.setTargetAtTime(baseFreq * .5, t, .1);
    this.filter.frequency.setTargetAtTime(turbo ? 620 : 280 + speed * 14, t, .12);
    this.gain.gain.setTargetAtTime(active ? .022 + speed * .0014 + (turbo ? .012 : 0) : 0, t, .15);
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

  chime(ringIndex = 0) {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const root = RING_NOTES[Math.max(0, Math.min(RING_NOTES.length - 1, ringIndex))];
    const chord = [root, root * 1.25];
    for (let i = 0; i < chord.length; i++) {
      const o = this.context.createOscillator(), g = this.context.createGain();
      o.type = i === 0 ? 'sine' : 'triangle';
      const start = t + i * .065;
      o.frequency.setValueAtTime(chord[i], start);
      g.gain.setValueAtTime(.085, start);
      g.gain.exponentialRampToValueAtTime(.001, start + .42);
      o.connect(g); g.connect(this.master);
      o.start(start); o.stop(start + .45);
    }
  }

  turboBoost() {
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    const o = this.context.createOscillator(), g = this.context.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(520, t + .22);
    g.gain.setValueAtTime(.06, t);
    g.gain.exponentialRampToValueAtTime(.001, t + .28);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + .3);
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
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      const o = this.context.createOscillator(), g = this.context.createGain();
      o.type = 'triangle';
      const start = t + i * .085;
      o.frequency.setValueAtTime(notes[i], start);
      g.gain.setValueAtTime(.095, start);
      g.gain.exponentialRampToValueAtTime(.001, start + .55);
      o.connect(g); g.connect(this.master);
      o.start(start); o.stop(start + .58);
    }
  }
}
