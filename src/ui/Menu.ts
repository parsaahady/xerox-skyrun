import { icon } from './icons';
import type { HandLabel } from '../hand/TrackingTypes';

export interface MenuActions {
  start: () => void;
  settings: () => void;
  controls: () => void;
  camera: () => void;
  preview: () => void;
  fullscreen: () => void;
  sidebar: () => void;
  handChoice: (label: HandLabel | 'auto') => void;
  recalibrate: () => void;
}

export class Menu {
  constructor(readonly root: HTMLElement, actions: MenuActions) {
    root.innerHTML = `
      <header class="topbar">
        <div class="brand"><span class="brand-icon">${icon('drone', 31)}</span><span class="brand-text"><b>XEROX</b><span>SKYRUN</span></span><span class="brand-version">ARCADE / 02</span></div>
        <div class="top-status"><i></i> LOCAL PARALLEL AI <span> / </span> <b>BODY + HAND</b></div>
        <div class="top-actions">
          <button id="sidebar-toggle" class="icon-button" aria-label="Toggle camera sidebar" aria-expanded="false" title="Camera sidebar">${icon('camera', 21)}</button>
          <button id="fullscreen-toggle" class="icon-button" aria-label="Enter fullscreen" title="Fullscreen">${icon('fullscreen', 21)}</button>
        </div>
      </header>
      <main id="main-view" aria-label="Race view">
        <canvas id="world" aria-label="XEROX SKYRUN 3D race course"></canvas>
        <div class="scene-vignette"></div>
        <div class="precision-flash" id="precision-flash" aria-hidden="true"></div>
        <section class="hero" id="hero">
          <div class="eyebrow"><span></span> THE SKY IS YOURS / 02</div>
          <h1>XEROX<br><em>SKYRUN<span>.</span></em></h1>
          <p class="tagline">Control the Sky. <strong>Race Beyond.</strong></p>
          <p class="hero-copy">An agile arcade race for everyone.<br>Move your body. Lift your hand. Close your fist for Overdrive.</p>
          <nav class="hero-buttons" aria-label="Main menu">
            <button class="primary-button" id="start">${icon('play', 19)}<span>PLAY</span>${icon('arrow', 20)}</button>
            <button class="secondary-button" id="hero-settings">${icon('sliders', 19)}<span>SETTINGS</span>${icon('chevron', 18)}</button>
            <button class="secondary-button" id="controls">${icon('info', 19)}<span>HOW TO PLAY</span>${icon('chevron', 18)}</button>
          </nav>
          <div class="hero-footnote"><i></i> NO CONTROLLER. 0.5S LOCK · COMBOS · GOLD RINGS.</div>
        </section>
        <aside class="course-card">
          <div class="card-top"><span><i></i> THE VALLEY RUN</span><span>02 / 02</span></div>
          <h2>Follow the river<span>.</span></h2>
          <p>10 rings (Gold ×2 &amp; Moving) + 8 Energy Orbs.</p>
          <ol class="course-zones"><li><b>01</b> Forest Entry</li><li><b>02</b> Gold Ridge ×2</li><li><b>03</b> River Skim</li><li><b>04</b> Moving Gates</li><li><b>05</b> Waterfall Overdrive</li></ol>
          <div class="course-foot"><span>${icon('target', 15)} 10 RINGS</span><span>${icon('bolt', 15)} 8 ORBS</span></div>
        </aside>
        <section class="race-hud" id="race-hud" aria-label="Race information">
          <div><span>SCORE</span><strong id="score">0000</strong></div>
          <div><span>RINGS</span><strong id="rings">00 / 10</strong></div>
          <div><span>COMBO</span><strong id="combo">×1.0</strong></div>
          <div><span>TIME</span><strong id="time">00:00.00</strong></div>
        </section>
        <div class="guidance" id="guidance">
          <span class="guide-dot"></span>
          <span id="next-label">NEXT RING 01</span>
          <b id="remaining">10 RINGS LEFT</b>
          <span class="guide-arrow" id="guide-arrow">↑</span>
        </div>
        <div class="target-marker" id="target-marker"><span></span><b id="target-text">01</b></div>
        <div class="race-message" id="race-message" role="status" aria-live="polite"></div>
        <div class="wind-effect" id="wind-effect" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <section class="flight-hud" id="flight-hud" aria-label="Flight telemetry">
          <div><span>ALTITUDE</span><strong id="altitude">6.0 <small>m</small></strong></div>
          <div><span>SPEED</span><strong id="speed">8.5 <small>m/s</small></strong></div>
          <div class="boost-cell">
            <span>FIST BOOST <b id="boost-pct">100%</b></span>
            <div class="boost-bar"><i id="boost-fill"></i></div>
            <strong id="turbo">BOOST READY</strong>
          </div>
        </section>
        <div class="control-gauge" id="control-gauge" aria-label="Live control gauge">
          <div class="steer-gauge">
            <span>L</span>
            <div class="steer-track"><i class="steer-center"></i><b id="gauge-steer-thumb"></b></div>
            <span>R</span>
          </div>
          <div class="alt-gauge">
            <span>ALT</span>
            <div class="alt-track"><em id="gauge-alt-target" title="Next ring height"></em><b id="gauge-alt-thumb"></b></div>
          </div>
        </div>
        <div class="tracking-hud" id="tracking-hud" aria-label="Tracking status">
          <span id="hud-body"><i></i> BODY OFFLINE</span>
          <span id="hud-hand"><i></i> HAND OFFLINE</span>
          <span id="hud-altitude"><i></i> ALTITUDE HOLD</span>
        </div>
        <div class="calibration" id="calibration" hidden>
          <div class="calibration-content">
            <span class="eyebrow" id="calibration-stage">QUICK LOCK · 0.5S</span>
            <h2 id="calibration-title" lang="fa" dir="rtl">راحت رو به دوربین بایست.</h2>
            <p id="calibration-subtitle">Stand naturally — locks your shoulders &amp; height in 0.5s. Close either fist anytime for Boost.</p>
            <div class="calibration-progress" id="calibration-progress-bar"><i id="calibration-progress"></i></div>
            <div class="calibration-tests">
              <span id="calibration-body-pill">SHOULDERS: WAITING</span>
              <span id="calibration-hand-pill">BOOST: ANY FIST</span>
            </div>
            <div class="calibration-live" id="calibration-live" hidden>
              <span class="live-tag">LIVE SHOULDER RESPONSE</span>
              <div class="steer-track"><i class="steer-center"></i><b id="cal-live-steer"></b></div>
            </div>
            <div class="hand-choice" aria-label="Boost hand preference">
              <button data-hand-choice="auto" class="mini-choice active">ANY FIST (BOOST)</button>
              <button data-hand-choice="Left" class="mini-choice">LEFT FIST</button>
              <button data-hand-choice="Right" class="mini-choice">RIGHT FIST</button>
            </div>
            <div class="countdown" id="countdown" hidden></div>
            <button class="primary-button compact" id="body-only-start" hidden>${icon('play', 16)} START NOW · شروع فوری</button>
            <button class="secondary-button" id="keyboard-fallback">${icon('keyboard', 19)} USE KEYBOARD INSTEAD</button>
            <button class="text-button" id="calibration-cancel">Cancel</button>
          </div>
        </div>
        <div class="recovery" id="recovery" hidden>
          <div><span class="eyebrow">SOFT RECOVERY</span><h2>Back to safe skies<span>.</span></h2><p>Your rings, score and time are safe.</p></div>
        </div>
      </main>
      <aside class="camera-card" id="camera-card" aria-label="Camera and tracking sidebar">
        <div class="camera-heading">
          <span>${icon('camera', 18)} CAMERA / TRACKING</span>
          <div>
            <button id="preview-toggle" class="mini-button" aria-label="Hide camera preview" title="Toggle camera preview">${icon('eye', 19)}</button>
            <button id="camera-toggle" class="mini-button camera-switch" aria-label="Enable camera">OFF</button>
          </div>
        </div>
        <div class="camera-view" id="camera-view">
          <div class="camera-placeholder" id="camera-placeholder">${icon('hand', 42)}<b>YOUR BODY. YOUR CONTROLS.</b><span>Camera is optional for keyboard play.</span></div>
          <canvas id="landmarks" width="640" height="480" aria-hidden="true"></canvas>
          <span class="camera-corner tl"></span><span class="camera-corner tr"></span><span class="camera-corner bl"></span><span class="camera-corner br"></span>
          <span class="camera-label" id="camera-label">LOCAL ONLY / MIRRORED INFERENCE</span>
        </div>
        <div class="camera-footer"><span id="camera-status"><i></i> OFFLINE</span><span id="camera-resolution">LOCAL CAPTURE</span></div>
        <div class="sidebar-section">
          <div class="sidebar-title"><span>LIVE TRACKING</span><span id="tracking-fps">POSE + HAND 24 FPS</span></div>
          <div class="tracking-row"><span>SHOULDERS / STEER</span><b id="body-status"><i></i> OFFLINE</b></div>
          <div class="tracking-row"><span>BODY / ALTITUDE</span><b id="altitude-status"><i></i> HOLD</b></div>
          <div class="tracking-row"><span>HAND / SPEED BOOST</span><b id="hand-status"><i></i> OFFLINE</b></div>
          <div class="tracking-row"><span>HAND CONFIDENCE</span><b id="hand-confidence">—</b></div>
          <div class="tracking-row"><span>BOOST HAND</span><b id="hand-label">ANY HAND · FIST</b></div>
          <div class="tracking-row"><span>GESTURE / SPEED</span><b id="gesture-status">NORMAL SPEED</b></div>
        </div>
        <div class="sidebar-section sidebar-help">
          <div class="sidebar-title"><span>BODY FLIGHT + FIST BOOST</span><span id="model-delegates">LOCAL / READY</span></div>
          <p>Lean or shift shoulders left/right to steer. Rise or dip slightly to climb/dive. Close either fist anytime for Boost &amp; Overdrive!</p>
          <button class="secondary-button compact" id="sidebar-recalibrate">${icon('reset', 16)} RECALIBRATE</button>
        </div>
      </aside>
      <div class="toast" id="toast" role="status" aria-live="polite"></div>
      <div id="modal-root"></div>
      <div class="loading" id="loading"><span class="loading-drone">${icon('drone', 44)}</span><b>PREPARING YOUR SKY</b><span>Generating PBR Textures &amp; Alpine Valley…</span></div>`;

    root.querySelector('#start')!.addEventListener('click', actions.start);
    root.querySelector('#hero-settings')!.addEventListener('click', actions.settings);
    root.querySelector('#controls')!.addEventListener('click', actions.controls);
    root.querySelector('#camera-toggle')!.addEventListener('click', actions.camera);
    root.querySelector('#preview-toggle')!.addEventListener('click', actions.preview);
    root.querySelector('#fullscreen-toggle')!.addEventListener('click', actions.fullscreen);
    root.querySelector('#sidebar-toggle')!.addEventListener('click', actions.sidebar);
    root.querySelector('#sidebar-recalibrate')!.addEventListener('click', actions.recalibrate);
    root.querySelectorAll<HTMLElement>('[data-hand-choice]').forEach(el =>
      el.addEventListener('click', () => actions.handChoice(el.dataset.handChoice as HandLabel | 'auto')),
    );
  }

  setPlaying(playing: boolean) {
    this.root.classList.toggle('playing', playing);
    this.root.querySelector('#hero')!.classList.toggle('hidden', playing);
  }

  flashPrecision(gold = false) {
    const el = this.root.querySelector<HTMLElement>('#precision-flash');
    if (!el) return;
    el.classList.remove('active', 'gold');
    void el.offsetWidth;
    el.classList.add('active');
    if (gold) el.classList.add('gold');
  }

  toast(message: string, duration = 3000) {
    const el = this.root.querySelector<HTMLElement>('#toast')!;
    el.textContent = message;
    el.classList.add('visible');
    clearTimeout((el as HTMLElement & { timer?: number }).timer);
    (el as HTMLElement & { timer?: number }).timer = window.setTimeout(() => el.classList.remove('visible'), duration);
  }

  raceMessage(message: string, duration = 1400, gold = false) {
    const el = this.root.querySelector<HTMLElement>('#race-message')!;
    el.textContent = message;
    el.classList.toggle('gold', gold);
    el.classList.add('visible');
    clearTimeout((el as HTMLElement & { timer?: number }).timer);
    (el as HTMLElement & { timer?: number }).timer = window.setTimeout(() => el.classList.remove('visible'), duration);
  }
}
