import { Renderer } from './Renderer';
import { GameScene } from './Scene';
import { Drone } from '../drone/Drone';
import { FlightController, LATERAL_VELOCITY_TAU, VERTICAL_VELOCITY_TAU } from '../drone/FlightController';
import { DroneCamera, CAMERA_LOOK_RATE, CAMERA_POSITION_RATE } from '../drone/DroneCamera';
import { DebugOverlay } from '../ui/DebugOverlay';
import type { DebugStats } from '../ui/DebugOverlay';
import { firstOrderT90, oneEuroCascadeT90, oneEuroT90 } from './Smoothing';
import { TUNING, handTargetFps } from './Tuning';
import { Webcam, CAMERA_FPS } from '../hand/Webcam';
import { PoseTracker } from '../hand/PoseTracker';
import { PlayerLock } from '../hand/PlayerLock';
import { SteeringController } from '../hand/Steering';
import type { HandData, HandLabel, PosePoint, ControlOutput } from '../hand/TrackingTypes';
import { Checkpoints } from '../gameplay/Checkpoints';
import { RaceTimer, ScoreTracker, isNewPersonalBest } from '../gameplay/RaceState';
import type { RaceResult } from '../gameplay/RaceState';
import { Menu } from '../ui/Menu';
import { HUD } from '../ui/HUD';
import { Settings } from '../ui/Settings';
import type { SettingsData } from '../ui/Settings';
import { controls } from '../ui/Controls';
import { CameraPreview } from '../ui/CameraPreview';
import { results } from '../ui/Results';
import { icon } from '../ui/icons';
import { FlightAudio } from './Audio';
import { parseLaunchOptions } from './LaunchOptions';
import type { LaunchOptions } from './LaunchOptions';
import { clamp } from './math';

export type Phase = 'menu' | 'calibration' | 'countdown' | 'race' | 'finished';
const emptyControl = (): ControlOutput => ({ steering: 0, verticalInput: 0, turbo: false, trackingValid: false });
const LITE_RENDER_INTERVAL = 1000 / 30;
const COUNTDOWN_STEP_MS = 500;
const rate = (times: number[], span = 1000) => {
  while (times.length > 1 && times[times.length - 1] - times[0] > span) times.shift();
  return times.length > 1 ? (times.length - 1) * 1000 / (times[times.length - 1] - times[0]) : 0;
};

export class Game {
  readonly renderer: Renderer;
  readonly scene: GameScene;
  readonly drone: Drone;
  readonly flight: FlightController;
  readonly camera: DroneCamera;
  readonly checkpoints: Checkpoints;
  readonly scoring = new ScoreTracker();
  readonly menu: Menu;
  readonly hud: HUD;
  readonly settings: Settings;
  readonly webcam: Webcam;
  readonly tracker: PoseTracker;
  readonly playerLock = new PlayerLock();
  readonly preview: CameraPreview;
  readonly steering: SteeringController;
  readonly audio: FlightAudio;
  readonly debug: DebugOverlay;
  readonly timer = new RaceTimer();
  readonly launch: LaunchOptions;
  readonly lite: boolean;

  phase: Phase = 'menu';
  playing = false;
  paused = false;
  trackingEnabled = false;
  cameraLoading = false;
  cameraLoadStage: 'idle' | 'webcam' | 'models' = 'idle';
  result: RaceResult | null = null;
  control: ControlOutput = emptyControl();

  private keys = new Set<string>();
  private lastTime = performance.now();
  private lastRender = 0;
  private shadowTime = 0;
  private hudTime = 0;
  private warmupFrames = 2;
  private devices: MediaDeviceInfo[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private countdownStart = 0;
  private lastCountdownBeat = 0;
  private resumeAfterCalibration = false;
  private wasRecovering = false;
  private wasTurbo = false;
  private modalKind: 'settings' | 'controls' | 'pause' | null = null;
  private lastPose: PosePoint[] = [];
  private lastHands: HandData[] = [];
  private lastTrackerPoseVersion = -1;
  private lastTrackerHandVersion = -1;
  private poseSampleTick = 0;
  private handSampleTick = 0;
  private pendingTakeover = false;
  private recoveryReason = '';
  private cameraGeneration = 0;
  private calibrationStage = '';
  private lastFps = 0;
  private renderFrameTimes: number[] = [];
  private renderFps = 0;
  private loopFrameTimes: number[] = [];
  private loopFps = 0;
  private lastDebug = 0;

  constructor(readonly root: HTMLElement) {
    this.launch = parseLaunchOptions(typeof location === 'undefined' ? '' : location.search);
    this.lite = this.launch.lite;
    this.menu = new Menu(root, {
      start: () => this.start(),
      settings: () => this.showSettings(),
      controls: () => this.showControls(),
      camera: () => void this.toggleCamera(),
      preview: () => this.settings.change({ preview: !this.settings.data.preview }),
      fullscreen: () => void this.fullscreen(),
      sidebar: () => this.toggleSidebar(),
      handChoice: label => this.chooseHand(label),
      recalibrate: () => this.recalibrate(),
    });
    this.renderer = new Renderer(root.querySelector<HTMLCanvasElement>('#world')!, this.lite);
    this.scene = new GameScene(this.lite);
    this.drone = new Drone();
    this.scene.scene.add(this.drone.group);
    this.flight = new FlightController();
    this.camera = new DroneCamera();
    this.checkpoints = new Checkpoints(this.flight.course);
    this.scene.scene.add(this.checkpoints.group);
    this.hud = new HUD(root);
    this.webcam = new Webcam();
    this.tracker = new PoseTracker(this.launch.delegate, this.lite, this.launch.infer, this.launch.maxPoses);
    this.preview = new CameraPreview(root);
    this.steering = new SteeringController();
    this.audio = new FlightAudio();
    this.settings = new Settings(root, (data, previous) => this.applySettings(data, previous), () => this.closeModal(), () => this.recalibrate());
    this.debug = new DebugOverlay(root);

    this.updateResolutionLabels();
    this.applySettings(this.settings.data);
    this.resize();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(root.querySelector('#main-view')!);
    }
    window.addEventListener('resize', () => this.resize(), { passive: true });
    document.addEventListener('fullscreenchange', () => { this.updateFullscreenButton(); this.resize(); });
    window.addEventListener('keydown', e => this.keydown(e));
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); if (this.phase === 'race' && !this.paused) this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.phase === 'race' && !this.paused) this.pause(); });

    root.querySelector('#body-only-start')!.addEventListener('click', () => {
      if (this.phase === 'calibration' && this.steering.completeBodyOnly()) this.beginCountdown();
    });
    root.querySelector('#keyboard-fallback')!.addEventListener('click', () => {
      this.steering.keyboardCalibration();
      this.beginCountdown();
    });
    root.querySelector('#calibration-cancel')!.addEventListener('click', () => this.mainMenu());

    setTimeout(() => root.querySelector('#loading')!.classList.add('finished'), 300);
    requestAnimationFrame(this.loop);
    (window as Window & { __SKYRUN__?: Game }).__SKYRUN__ = this;
  }

  private resize() {
    const main = this.root.querySelector<HTMLElement>('#main-view')!;
    const w = main.clientWidth || innerWidth, h = main.clientHeight || innerHeight;
    this.renderer.resize(w, h);
    this.camera.resize(w, h);
  }

  private updateResolutionLabels() {
    const label = this.root.querySelector<HTMLElement>('#camera-label');
    const resolution = this.root.querySelector<HTMLElement>('#camera-resolution');
    if (label) label.textContent = `LOCAL PARALLEL / 4:3 · ${this.launch.infer.width} × ${this.launch.infer.height} INFERENCE`;
    if (resolution) resolution.textContent = `${this.launch.capture.width} × ${this.launch.capture.height} CAPTURE`;
  }

  private applySettings(data: SettingsData, previous?: SettingsData) {
    const quality = this.lite ? 'low' : data.quality;
    if (quality !== this.renderer.quality) this.setQuality(quality);
    else { this.renderer.setQuality(quality); this.scene.lighting.setQuality(quality); }
    this.scene.setTheme(data.theme);
    this.audio.setVolume(data.volume);
    this.audio.setSound(data.sound);
    this.preview.setVisible(data.preview);
    this.steering.sensitivity = data.bodySensitivity;
    this.steering.verticalSensitivity = data.handSensitivity;
    this.steering.smoothing = data.bodySmoothing;
    this.steering.verticalSmoothing = data.handSmoothing;
    this.steering.invert = data.invertSteering;
    this.steering.hand.sensitivity = data.handSensitivity;
    this.steering.hand.smoothing = data.handSmoothing;
    this.flight.settings.forwardSpeed = data.normalSpeed;
    this.flight.settings.turboSpeed = data.turboSpeed;
    this.flight.settings.unlimitedBoost = data.unlimitedBoost;
    this.checkpoints.flowMode = data.arcadeFlow;
    if (previous && previous.deviceId !== data.deviceId && this.webcam.stream) void this.toggleCamera(true);
  }

  setQuality(q: SettingsData['quality']) {
    const quality = this.lite ? 'low' : q;
    this.scene.world.setQuality(quality);
    this.renderer.setQuality(quality);
    this.scene.lighting.setQuality(quality);
  }

  start() {
    this.closeModal();
    this.phase = 'calibration';
    this.playing = false;
    this.paused = false;
    this.resumeAfterCalibration = false;
    this.result = null;
    this.keys.clear();
    this.flight.reset();
    this.checkpoints.reset();
    this.scoring.reset();
    this.timer.reset();
    this.steering.reset();
    this.steering.beginCalibration();
    this.control = emptyControl();
    this.menu.setPlaying(false);
    this.root.dataset.state = 'calibration';
    this.showCalibration();
    this.audio.start();
    if (!this.webcam.stream && !this.cameraLoading) void this.toggleCamera(true);
  }

  recalibrate() {
    if (this.phase === 'finished') { this.start(); return; }
    this.closeModal();
    if (this.phase === 'race') { this.resumeAfterCalibration = true; this.paused = true; this.timer.pause(); }
    else this.resumeAfterCalibration = false;
    this.phase = 'calibration';
    this.playing = false;
    this.keys.clear();
    this.steering.beginCalibration();
    this.control = emptyControl();
    this.showCalibration();
    this.root.dataset.state = 'calibration';
    if (!this.webcam.stream && !this.cameraLoading) void this.toggleCamera(true);
  }

  private chooseHand(label: HandLabel | 'auto') {
    if (this.phase !== 'calibration') return;
    this.steering.chooseHand(label);
    this.root.querySelectorAll<HTMLElement>('[data-hand-choice]').forEach(el =>
      el.classList.toggle('active', el.dataset.handChoice === label),
    );
    this.calibrationStage = '';
  }

  private showCalibration() {
    const el = this.root.querySelector<HTMLElement>('#calibration')!;
    el.hidden = false;
    this.root.querySelector<HTMLElement>('#calibration-progress')!.style.width = '0%';
    this.root.querySelector<HTMLElement>('#calibration-progress-bar')!.classList.remove('loading-pulse');
    this.root.querySelector<HTMLElement>('#countdown')!.hidden = true;
    this.root.querySelector<HTMLElement>('#calibration-live')!.hidden = true;
    this.root.querySelector<HTMLElement>('#body-only-start')!.hidden = true;
    this.root.querySelector<HTMLElement>('#keyboard-fallback')!.hidden = false;
    this.calibrationStage = '';
    this.root.querySelectorAll<HTMLElement>('[data-hand-choice]').forEach(btn =>
      btn.classList.toggle('active', btn.dataset.handChoice === 'auto'),
    );
    if (innerWidth <= 760) this.root.classList.add('sidebar-expanded');
    this.updateSidebarButton();
    this.renderCalibration();
  }

  private renderCalibration() {
    const loading = this.cameraLoading || (!this.trackingEnabled && !!this.webcam.stream);
    const bodyReady = this.steering.bodyProgress >= 1;
    const handChoice = this.steering.hand.preference;
    const key = `${loading ? this.cameraLoadStage : 'live'}:${this.steering.bodyValid}:${bodyReady}:${Math.round(this.steering.bodyProgress * 10)}:${handChoice}`;

    const bar = this.root.querySelector<HTMLElement>('#calibration-progress-bar')!;
    const fill = this.root.querySelector<HTMLElement>('#calibration-progress')!;
    bar.classList.toggle('loading-pulse', loading);

    if (key !== this.calibrationStage) {
      this.calibrationStage = key;
      const title = this.root.querySelector<HTMLElement>('#calibration-title')!;
      const subtitle = this.root.querySelector<HTMLElement>('#calibration-subtitle')!;
      const label = this.root.querySelector<HTMLElement>('#calibration-stage')!;
      const bodyPill = this.root.querySelector<HTMLElement>('#calibration-body-pill')!;
      const handPill = this.root.querySelector<HTMLElement>('#calibration-hand-pill')!;
      const bodyOnlyBtn = this.root.querySelector<HTMLElement>('#body-only-start')!;

      if (loading) {
        label.textContent = this.cameraLoadStage === 'models' ? 'PREPARING AI / PARALLEL' : 'CONNECTING CAMERA';
        title.textContent = this.cameraLoadStage === 'models' ? 'در حال آماده‌سازی هوش مصنوعی...' : 'در حال اتصال به دوربین...';
        subtitle.textContent = this.cameraLoadStage === 'models'
          ? 'Loading local Pose + Hand workers in parallel…'
          : 'Waiting for webcam permission. You can also play with the keyboard.';
        bodyPill.textContent = 'SHOULDERS: LOADING';
        handPill.textContent = 'BOOST: LOADING';
        bodyPill.className = '';
        handPill.className = '';
        bodyOnlyBtn.hidden = true;
      } else {
        label.textContent = 'QUICK BODY LOCK · 0.5S';
        if (!this.steering.bodyValid) {
          title.textContent = 'راحت رو به دوربین بایست.';
          subtitle.textContent = 'Step into frame so both shoulders are clearly visible.';
        } else {
          title.textContent = 'عالیه! نیم ثانیه ثابت بمون...';
          subtitle.textContent = 'Locking shoulder lean center & neutral height. Close either fist anytime for Boost!';
        }

        bodyPill.textContent = bodyReady ? '✓ BODY + HEIGHT LOCKED' : this.steering.bodyValid ? `LOCKING ${Math.round(this.steering.bodyProgress * 100)}%` : 'SHOULDERS: WAITING';
        bodyPill.classList.toggle('passed', bodyReady);
        bodyPill.classList.toggle('current', this.steering.bodyValid && !bodyReady);

        handPill.textContent = handChoice === 'auto' ? 'BOOST: ANY FIST' : `BOOST: ${handChoice.toUpperCase()} FIST`;
        handPill.classList.add('passed');
        bodyOnlyBtn.hidden = true;
      }

      this.root.querySelectorAll<HTMLElement>('[data-hand-choice]').forEach(el =>
        el.classList.toggle('active', el.dataset.handChoice === handChoice),
      );
    }

    if (!loading) fill.style.width = `${Math.round(this.steering.progress * 100)}%`;
  }

  private beginCountdown() {
    this.phase = 'countdown';
    this.steering.hand.clearTurbo();
    this.control = emptyControl();
    this.countdownStart = performance.now();
    this.lastCountdownBeat = 3;
    this.audio.countdown(false);

    this.root.querySelector<HTMLElement>('#calibration-progress-bar')!.classList.remove('loading-pulse');
    this.root.querySelector<HTMLElement>('#calibration-title')!.textContent = 'عالیه! آماده پرواز شو.';
    this.root.querySelector<HTMLElement>('#calibration-subtitle')!.textContent = 'Move left/right to feel instant response — forward flight is automatic.';
    this.root.querySelector<HTMLElement>('#calibration-stage')!.textContent = 'LOCKED · READY';
    this.root.querySelector<HTMLElement>('#calibration-progress')!.style.width = '100%';
    this.root.querySelector<HTMLElement>('#countdown')!.hidden = false;
    this.root.querySelector<HTMLElement>('#countdown')!.textContent = '3';
    this.root.querySelector<HTMLElement>('#calibration-live')!.hidden = !this.trackingEnabled;
    this.root.querySelector<HTMLElement>('#body-only-start')!.hidden = true;
    this.root.querySelector<HTMLElement>('#keyboard-fallback')!.hidden = true;
    this.root.querySelector('#calibration-body-pill')!.classList.add('passed');
    this.root.querySelector('#calibration-hand-pill')!.classList.add('passed');
  }

  startRace() {
    this.phase = 'race';
    this.playing = true;
    this.paused = false;
    this.wasTurbo = false;
    this.root.dataset.state = 'playing';
    this.root.querySelector<HTMLElement>('#calibration')!.hidden = true;
    this.menu.setPlaying(true);
    this.camera.snap(this.flight);
    this.checkpoints.setPrevious(this.flight.position);
    if (this.resumeAfterCalibration) this.timer.resume();
    else this.timer.start();
    this.resumeAfterCalibration = false;
    this.audio.countdown(true);
    this.hud.update(this.flight, this.checkpoints, this.camera.camera, 0, this.control.steering, this.scoring);
  }

  private async toggleCamera(force = false) {
    if (this.cameraLoading) {
      if (!force) { this.stopCamera(); return; }
      this.cameraGeneration++;
      this.webcam.stop();
      this.tracker.close();
      this.cameraLoading = false;
    }
    if (this.webcam.stream && !force) { this.stopCamera(); return; }
    const generation = ++this.cameraGeneration;
    this.cameraLoading = true;
    this.cameraLoadStage = 'webcam';
    this.playerLock.reset();
    this.preview.status('CONNECTING');
    if (this.phase === 'calibration') this.renderCalibration();

    try {
      this.webcam.stop();
      this.tracker.close();
      this.trackingEnabled = false;
      await this.webcam.start(this.settings.data.deviceId, this.launch.capture);
      if (generation !== this.cameraGeneration) return;
      this.preview.attach(this.webcam.video);
      this.cameraLoadStage = 'models';
      this.preview.status('LOADING AI');
      if (this.phase === 'calibration') this.renderCalibration();
      this.devices = await this.webcam.devices();
      await this.tracker.init();
      if (generation !== this.cameraGeneration) return;
      this.trackingEnabled = true;
      this.preview.setEnabled(true);
      this.preview.status('READY', true);
    } catch (e) {
      if (generation !== this.cameraGeneration) return;
      const message = e instanceof Error ? e.message : String(e);
      this.stopCamera();
      this.preview.status('OFFLINE');
      this.menu.toast(
        message.includes('Permission') || message.includes('denied')
          ? 'Camera permission denied. Keyboard fallback is available.'
          : message.includes('NotFound')
            ? 'No webcam found. Keyboard fallback is available.'
            : `Camera unavailable. ${message.slice(0, 70)}`,
      );
      if (this.phase === 'calibration') {
        this.root.querySelector<HTMLElement>('#calibration-title')!.textContent = 'دوربین در دسترس نیست.';
        this.root.querySelector<HTMLElement>('#calibration-subtitle')!.textContent = 'Camera unavailable. Allow access or use the keyboard.';
      }
    } finally {
      if (generation === this.cameraGeneration) {
        this.cameraLoading = false;
        this.cameraLoadStage = 'idle';
        if (this.phase === 'calibration') this.renderCalibration();
      }
    }
  }

  private stopCamera() {
    this.cameraGeneration++;
    this.cameraLoading = false;
    this.cameraLoadStage = 'idle';
    this.webcam.stop();
    this.tracker.close();
    this.trackingEnabled = false;
    this.playerLock.reset();
    this.pendingTakeover = false;
    this.preview.reset();
    this.steering.value = 0;
    this.steering.bodyValid = false;
    this.steering.hand.valid = false;
    this.steering.hand.value = 0;
    this.steering.hand.gesture = 'NONE';
    this.steering.hand.confidence = 0;
    this.steering.hand.clearTurbo();
    this.control = emptyControl();
  }

  private showControls() {
    if (this.phase === 'race') { this.paused = true; this.timer.pause(); }
    this.modalKind = 'controls';
    controls(this.root, () => this.closeModal());
  }

  private showSettings() {
    if (this.phase === 'race') { this.paused = true; this.timer.pause(); }
    this.modalKind = 'settings';
    this.settings.open(this.devices);
    void this.webcam.devices().then(devices => {
      if (devices.length) {
        this.devices = devices;
        if (this.settings.isOpen) this.settings.setDevices(devices);
      }
    }).catch(() => {});
  }

  private closeModal() {
    if (this.settings.isOpen) { this.settings.close(); return; }
    const modal = this.root.querySelector<HTMLElement>('#modal-root')!;
    modal.classList.remove('open');
    modal.innerHTML = '';
    this.modalKind = null;
    if (this.phase === 'race' && this.paused) { this.paused = false; this.timer.resume(); }
  }

  private pause() {
    if (this.phase !== 'race' || this.paused) return;
    this.paused = true;
    this.timer.pause();
    this.steering.hand.clearTurbo();
    this.modalKind = 'pause';
    const modal = this.root.querySelector<HTMLElement>('#modal-root')!;
    modal.classList.add('open');
    modal.innerHTML = `<div class="modal-backdrop"></div><section class="modal pause-modal" role="dialog" aria-modal="true"><div class="modal-heading"><div><span class="eyebrow">TAKE A BREATH</span><h2>Race paused<span>.</span></h2></div></div><p>Your sky will be right here.</p><button class="primary-button" id="resume">RESUME ${icon('play', 18)}</button><div class="pause-actions"><button class="secondary-button compact" id="pause-settings">SETTINGS</button><button class="secondary-button compact" id="pause-controls">HOW TO PLAY</button></div><button class="text-button" id="return-menu">${icon('home', 16)} MAIN MENU</button></section>`;
    modal.querySelector('#resume')!.addEventListener('click', () => this.closeModal());
    modal.querySelector('#pause-settings')!.addEventListener('click', () => this.showSettings());
    modal.querySelector('#pause-controls')!.addEventListener('click', () => this.showControls());
    modal.querySelector('#return-menu')!.addEventListener('click', () => this.mainMenu());
    modal.querySelector('.modal-backdrop')!.addEventListener('click', () => this.closeModal());
  }

  mainMenu() {
    this.phase = 'menu';
    this.playing = false;
    this.paused = false;
    this.result = null;
    this.keys.clear();
    this.timer.reset();
    this.flight.reset();
    this.checkpoints.reset();
    this.scoring.reset();
    this.steering.reset();
    this.closeModal();
    this.menu.setPlaying(false);
    this.root.dataset.state = 'menu';
    this.root.classList.remove('turbo-active', 'overdrive-active');
    this.root.querySelector<HTMLElement>('#calibration')!.hidden = true;
    this.root.querySelector<HTMLElement>('#recovery')!.hidden = true;
    this.root.querySelector<HTMLElement>('#race-message')!.classList.remove('visible');
    this.stopCamera();
  }

  private finishRace() {
    if (this.phase !== 'race') return;
    this.timer.stop();
    this.flight.velocity.set(0, 0, 0);
    this.flight.lateralVelocity = 0;
    this.flight.verticalVelocity = 0;
    this.flight.speed = 0;
    this.flight.turbo = false;
    this.flight.overdrive = false;
    this.steering.hand.clearTurbo();
    this.phase = 'finished';
    this.playing = false;
    this.paused = false;
    const finalized = this.scoring.finalize(this.timer.elapsed, this.flight.peakSpeed);
    finalized.isPersonalBest = isNewPersonalBest(finalized.finalScore);
    this.result = finalized;
    this.root.dataset.state = 'finished';
    this.audio.finish();
    this.menu.raceMessage('FINISH!', 1700, true);
    results(this.root, this.result, () => this.start(), () => this.mainMenu());
  }

  private keydown(e: KeyboardEvent) {
    if (e.code === 'Backquote' || e.code === 'F3') { e.preventDefault(); this.debug.toggle(); return; }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
      if (e.code === 'Escape') { e.preventDefault(); this.closeModal(); }
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.phase === 'finished') return;
      if (this.root.querySelector('#modal-root')!.classList.contains('open')) this.closeModal();
      else if (this.phase === 'race') this.pause();
      else if (this.phase === 'calibration' || this.phase === 'countdown') this.mainMenu();
      return;
    }
    if (this.phase === 'calibration' && (e.code === 'Space' || e.code === 'Enter') && this.steering.bodyValid) {
      e.preventDefault();
      if (this.steering.completeBodyOnly()) this.beginCountdown();
      return;
    }
    if (e.code === 'KeyC' && (this.phase === 'race' || this.phase === 'countdown')) {
      e.preventDefault();
      const mode = this.camera.toggleMode();
      this.drone.group.visible = mode !== 'fpv';
      this.menu.toast(mode === 'fpv' ? 'FPV COCKPIT VIEW (Press C for Chase)' : 'CHASE CAMERA VIEW');
      return;
    }
    if (this.phase !== 'race' || this.paused || this.modalKind) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
    }
  }

  private keyboard() {
    return {
      steering: (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0),
      verticalInput: (this.keys.has('ArrowUp') || this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('ArrowDown') || this.keys.has('KeyS') ? 1 : 0),
      turbo: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
    };
  }

  private pose(now: number) {
    if (!this.trackingEnabled || !this.tracker.ready) return [];
    const fresh = this.tracker.lastSeen === 0 || now - this.tracker.lastSeen < 1000;
    const lock = this.playerLock.update(fresh ? this.tracker.poses : [], now, this.tracker.poseVersion);
    if (lock.takeover) this.pendingTakeover = true;
    return lock.pose ?? [];
  }

  private hands(now: number) {
    return this.trackingEnabled && this.tracker.ready && (this.tracker.handLastSeen === 0 || now - this.tracker.handLastSeen < 400)
      ? this.tracker.hands
      : [];
  }

  private toggleSidebar() {
    this.root.classList.toggle('sidebar-expanded');
    this.updateSidebarButton();
    this.resize();
  }

  private updateSidebarButton() {
    const expanded = this.root.classList.contains('sidebar-expanded');
    this.root.querySelector('#sidebar-toggle')!.setAttribute('aria-expanded', String(expanded));
  }

  private async fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (this.root.classList.contains('fullscreen-fallback')) this.root.classList.remove('fullscreen-fallback');
      else if (this.root.requestFullscreen) await this.root.requestFullscreen();
      else this.root.classList.add('fullscreen-fallback');
    } catch {
      this.root.classList.toggle('fullscreen-fallback');
    }
    this.updateFullscreenButton();
    this.resize();
  }

  private updateFullscreenButton() {
    const full = !!document.fullscreenElement || this.root.classList.contains('fullscreen-fallback');
    const button = this.root.querySelector('#fullscreen-toggle')!;
    button.setAttribute('aria-label', full ? 'Exit fullscreen' : 'Enter fullscreen');
    button.setAttribute('title', full ? 'Exit fullscreen' : 'Fullscreen');
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const rawDt = Math.max((now - this.lastTime) / 1000, .0001);
    const dt = Math.min(rawDt, .05);
    const controlDt = Math.min(rawDt, .25);
    this.lastTime = now;
    if (this.warmupFrames > 0) this.warmupFrames--;
    else this.renderer.adapt(rawDt * 1000);

    this.loopFrameTimes.push(now);
    this.loopFps = rate(this.loopFrameTimes, 1000);
    this.renderFps = rate(this.renderFrameTimes, 1000);

    if (this.trackingEnabled && this.webcam.stream) {
      void this.tracker.update(this.webcam.video, this.settings.data.trackingFps, this.webcam.frameCount);
    }

    const points = this.pose(now);
    const hands = this.hands(now);
    if (points !== this.lastPose || this.tracker.poseVersion !== this.lastTrackerPoseVersion) {
      this.lastTrackerPoseVersion = this.tracker.poseVersion;
      this.poseSampleTick++;
    }
    if (hands !== this.lastHands || this.tracker.handVersion !== this.lastTrackerHandVersion) {
      this.lastTrackerHandVersion = this.tracker.handVersion;
      this.handSampleTick++;
    }
    this.lastPose = points;
    this.lastHands = hands;

    if (this.pendingTakeover) {
      this.pendingTakeover = false;
      if (this.phase === 'menu') this.menu.toast('NEW PLAYER READY');
      else if (this.phase === 'finished') { this.start(); this.menu.toast('NEW PLAYER · QUICK CALIBRATING'); }
      else if (this.phase === 'calibration') { this.steering.beginCalibration(); this.menu.toast('NEW PLAYER DETECTED'); }
      else if (this.phase === 'race') this.menu.toast('PLAYER RE-LOCKED');
    }

    if (this.phase === 'calibration') {
      if (this.trackingEnabled) {
        this.control = this.steering.update(points, hands, now, controlDt, this.poseSampleTick, this.handSampleTick);
      }
      this.renderCalibration();
      if (this.steering.stage === 'done' && !this.steering.calibrating) this.beginCountdown();
    }

    if (this.phase === 'countdown') {
      if (this.trackingEnabled) {
        this.control = this.steering.update(points, hands, now, controlDt, this.poseSampleTick, this.handSampleTick);
        const liveSteer = this.root.querySelector<HTMLElement>('#cal-live-steer');
        if (liveSteer) liveSteer.style.left = `${clamp(50 + this.control.steering * 46, 4, 96)}%`;
      }
      const elapsed = now - this.countdownStart;
      const remaining = 3 - Math.floor(elapsed / COUNTDOWN_STEP_MS);
      if (remaining > 0 && remaining < this.lastCountdownBeat) {
        this.lastCountdownBeat = remaining;
        this.audio.countdown(false);
      }
      this.root.querySelector<HTMLElement>('#countdown')!.textContent = String(Math.max(1, Math.min(3, remaining)));
      if (remaining <= 0) this.startRace();
    }

    if (this.phase === 'menu' && this.trackingEnabled) {
      this.control = this.steering.update(points, hands, now, controlDt, this.poseSampleTick, this.handSampleTick);
    }

    if (this.phase === 'race' && !this.paused) {
      if (this.trackingEnabled) {
        this.control = this.steering.update(points, hands, now, controlDt, this.poseSampleTick, this.handSampleTick);
      } else {
        this.control = emptyControl();
      }
      const keyboard = this.keyboard();
      if (keyboard.steering) this.control.steering = keyboard.steering;
      if (keyboard.verticalInput) this.control.verticalInput = keyboard.verticalInput;
      if (keyboard.turbo) this.control.turbo = true;
      if (this.trackingEnabled) {
        this.preview.status(points.length || hands.length ? 'TRACKING' : 'TRACKING LOST', points.length > 0 || hands.length > 0);
      }
    }

    const calProg = Math.round(this.steering.bodyProgress * 20);
    this.preview.draw(points, hands, this.steering.hand.selected, {
      calibrating: this.phase === 'calibration',
      countdown: this.phase === 'countdown',
      neutralX: this.steering.neutral?.x ?? null,
      neutralY: this.steering.neutral?.y ?? null,
      bodyX: this.steering.currentBody?.x ?? null,
      bodyY: this.steering.currentBody?.y ?? null,
      bodyProgress: this.steering.bodyProgress,
      turbo: this.control.turbo || this.flight.turbo,
      tentativeHand: this.steering.hand.tentative,
      signature: `${this.poseSampleTick}:${this.handSampleTick}:${this.phase}:${calProg}:${this.steering.hand.selected ?? ''}:${this.control.turbo ? 1 : 0}`,
    });

    const active = this.phase === 'race' && !this.paused;
    this.wasRecovering = this.flight.recovering;
    this.flight.update(dt, this.control, active);

    if (active && this.flight.turbo && !this.wasTurbo) this.audio.turboBoost(false);
    this.wasTurbo = active && this.flight.turbo;

    if (this.wasRecovering && !this.flight.recovering) {
      this.checkpoints.setPrevious(this.flight.position);
      this.recoveryReason = '';
    }
    if (this.flight.collision && !this.wasRecovering) {
      this.recoveryReason = this.flight.collision;
      this.scoring.recordRecovery();
      this.audio.miss();
      this.menu.raceMessage('SAFE RECOVERY · COMBO RESET', 1400);
    }
    this.root.querySelector<HTMLElement>('#recovery')!.hidden = !this.flight.recovering;

    this.drone.group.visible = this.camera.mode !== 'fpv' || this.phase === 'menu';
    this.drone.group.position.copy(this.flight.position);
    this.drone.group.rotation.set(this.flight.pitch, this.flight.yaw, this.flight.roll);
    if (this.phase === 'menu') this.drone.group.position.y += Math.sin(now * .0015) * .12;
    this.drone.update(dt, this.flight.boostLevel, active && !this.flight.recovering);
    this.camera.update(dt, this.flight, this.phase === 'menu');
    this.scene.update(dt, this.camera.camera.position);

    const event = this.checkpoints.update(dt, this.flight.position, active && !this.flight.recovering);
    if (event === 'ring') {
      const detail = this.checkpoints.lastDetail;
      const grade = detail.grade ?? 'GOOD';
      const isGold = !!detail.isGold;
      const isBoosted = this.flight.turbo || this.flight.overdrive;
      const scored = this.scoring.recordRing(grade, isGold, isBoosted, detail.accuracy ?? .5);
      const triggerOverdrive = isGold || this.flight.turbo;
      this.flight.addBoostEnergy(scored.boostRefill, triggerOverdrive);
      this.flight.checkpoint(detail.gateIndex ?? Math.max(0, this.checkpoints.index - 1));
      this.audio.chime(detail.gateIndex ?? 0, grade === 'PERFECT', isGold);
      if (triggerOverdrive) this.audio.turboBoost(true);
      if (isGold || grade === 'PERFECT') this.menu.flashPrecision(isGold || grade === 'PERFECT');

      const tag = isGold ? `★ GOLD ${grade}!` : grade === 'PERFECT' ? 'PERFECT!' : grade === 'GREAT' ? 'GREAT!' : 'RING';
      const comboText = scored.streak >= 2 ? ` · ×${scored.multiplier}` : '';
      const boostText = triggerOverdrive ? ' · OVERDRIVE!' : '';
      this.menu.raceMessage(`${tag} +${scored.total}${comboText}${boostText}`, 1250, isGold || grade === 'PERFECT');
    } else if (event === 'orb') {
      const orb = this.scoring.recordOrb();
      this.flight.addBoostEnergy(orb.boostRefill, false);
      this.audio.orb();
      this.menu.raceMessage(`+${orb.points} ORB · +BOOST`, 900, true);
    } else if (event === 'miss') {
      this.scoring.recordMiss();
      this.audio.miss();
      if (this.checkpoints.flowMode) {
        this.menu.raceMessage('RING MISSED · COMBO RESET', 1200);
      } else {
        this.menu.raceMessage('RING MISSED · TRY AGAIN', 1400);
        this.flight.recover();
      }
    } else if (event === 'early-finish') {
      this.audio.miss();
      this.menu.raceMessage('COLLECT ALL RINGS FIRST!', 2000);
      this.flight.recover();
    } else if (event === 'finish-outside') {
      this.audio.miss();
      this.menu.raceMessage('FINISH MISSED · TRY AGAIN', 1400);
      this.flight.recover();
    } else if (event === 'finish') {
      this.finishRace();
    }

    this.audio.update(this.flight.speed, active && !this.flight.recovering, this.flight.boostLevel);
    this.shadowTime += dt;
    if (this.shadowTime > .35) {
      this.shadowTime = 0;
      if (active && !this.lite) this.renderer.renderer.shadowMap.needsUpdate = true;
    }

    const renderDue = !this.lite || now - this.lastRender >= LITE_RENDER_INTERVAL - 1;
    const loadingRenderDue = !this.cameraLoading || now - this.lastRender > (this.renderer.software ? 700 : 120);
    if (renderDue && loadingRenderDue) {
      this.renderer.render(this.scene.scene, this.camera.camera);
      this.lastRender = now;
      this.renderFrameTimes.push(now);
    }

    this.hudTime += rawDt;
    if (this.hudTime > .05) {
      this.hudTime = 0;
      if (this.phase === 'race' || this.phase === 'finished') {
        this.hud.update(this.flight, this.checkpoints, this.camera.camera, this.timer.elapsed, this.control.steering, this.scoring);
      }
      this.hud.tracking(this.steering, this.flight, this.trackingEnabled);
      if (this.trackingEnabled && now - this.lastFps > 1000) {
        this.lastFps = now;
        const fps = this.root.querySelector<HTMLElement>('#tracking-fps')!;
        fps.textContent = `POSE ${this.tracker.poseFps.toFixed(0)} / HAND ${this.tracker.handFps.toFixed(0)} FPS`;
        const delegates = this.root.querySelector<HTMLElement>('#model-delegates')!;
        delegates.textContent = `LOCAL / ${this.tracker.delegates.pose} + ${this.tracker.delegates.hand}`;
      }
    }
    if (this.debug.visible && now - this.lastDebug > 200) {
      this.lastDebug = now;
      this.debug.update(this.debugStats());
    }
  };

  toggleDebug() { return this.debug.toggle(); }

  private debugStats(): DebugStats {
    const now = performance.now(), tracking = this.trackingEnabled && this.tracker.ready;
    const poseAge = this.tracker.poseCapturedAt ? now - this.tracker.poseCapturedAt : NaN;
    const handAge = this.tracker.handCapturedAt ? now - this.tracker.handCapturedAt : NaN;
    let inputAge = NaN, inputSource = 'none';
    if (tracking && this.steering.bodyValid && Number.isFinite(poseAge)) { inputAge = poseAge; inputSource = 'body'; }
    if (tracking && this.steering.hand.valid && Number.isFinite(handAge) && (!Number.isFinite(inputAge) || handAge > inputAge)) { inputAge = handAge; inputSource = 'hand'; }
    const bodyTau = this.steering.smoothing, handTau = this.steering.hand.smoothing;
    const bodyFilter = { tau: bodyTau, beta: TUNING.input.oneEuro.bodyBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz };
    const handFilter = { tau: handTau, beta: TUNING.input.oneEuro.handBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz };
    const probe = this.tracker.workerMode ? this.tracker.gpu.worker : this.tracker.gpu.main;
    const gpuProbe = probe ?? { available: false, vendor: '', renderer: '', software: false };
    return {
      now, cameraFps: this.webcam.cameraFps, videoWidth: this.webcam.video.videoWidth, videoHeight: this.webcam.video.videoHeight, inferWidth: this.launch.infer.width, inferHeight: this.launch.infer.height,
      poseInference: this.tracker.poseInference, handInference: this.tracker.handInference,
      poseFps: this.tracker.poseFps, handFps: this.tracker.handFps, targetFps: this.settings.data.trackingFps, handTargetFps: handTargetFps(this.lite, this.settings.data.trackingFps),
      poseAge, handAge, inputAge, inputSource,
      poseCapturedAt: this.tracker.poseCapturedAt, poseReceivedAt: this.tracker.poseReceivedAt,
      handCapturedAt: this.tracker.handCapturedAt, handReceivedAt: this.tracker.handReceivedAt,
      renderFps: this.renderFps, loopFps: this.loopFps, pixelRatio: this.renderer.renderer.getPixelRatio(), phase: this.phase, tracking, worker: this.tracker.workerMode,
      lite: this.lite, shadows: this.renderer.renderer.shadowMap.enabled, quality: this.renderer.quality, renderCap: 30,
      playerLock: { state: this.playerLock.state, detected: this.playerLock.detected, shoulderWidth: this.playerLock.profile?.shoulderWidth ?? 0, takeovers: this.playerLock.takeovers },
      delegates: { ...this.tracker.delegates },
      delegateMode: this.launch.delegate, requestedDelegates: { ...this.tracker.requestedDelegates }, backendNotes: { ...this.tracker.backendNotes },
      gpuProbe: { ...gpuProbe, scope: this.tracker.workerMode ? 'worker' : 'main-thread' },
      tuning: { bodySmoothing: bodyTau, handSmoothing: handTau, bodyBeta: TUNING.input.oneEuro.bodyBeta, handBeta: TUNING.input.oneEuro.handBeta },
      t90: {
        bodySmoothing: oneEuroT90(bodyFilter) * 1000, handSmoothing: oneEuroT90(handFilter) * 1000,
        lateralVelocity: firstOrderT90(LATERAL_VELOCITY_TAU) * 1000, verticalVelocity: firstOrderT90(VERTICAL_VELOCITY_TAU) * 1000,
        steeringToLateralVelocity: oneEuroCascadeT90(bodyFilter, [LATERAL_VELOCITY_TAU]) * 1000,
        handToVerticalVelocity: oneEuroCascadeT90(handFilter, [VERTICAL_VELOCITY_TAU]) * 1000,
        cameraPosition: firstOrderT90(1 / CAMERA_POSITION_RATE) * 1000, cameraLook: firstOrderT90(1 / CAMERA_LOOK_RATE) * 1000,
        steeringToCamera: oneEuroCascadeT90(bodyFilter, [LATERAL_VELOCITY_TAU, 1 / CAMERA_POSITION_RATE]) * 1000,
      },
    };
  }

  get diagnostics() {
    return {
      phase: this.phase, paused: this.paused, tracking: this.trackingEnabled, camera: !!this.webcam.stream, worker: this.tracker.workerMode, ready: this.tracker.ready, error: this.tracker.error,
      latency: this.tracker.latency, handLatency: this.tracker.handLatency, poseInference: this.tracker.poseInference, handInference: this.tracker.handInference,
      poseFps: this.tracker.poseFps, handFps: this.tracker.handFps, poseTargetFps: this.settings.data.trackingFps, handTargetFps: handTargetFps(this.lite, this.settings.data.trackingFps),
      cameraRequested: [this.launch.capture.width, this.launch.capture.height, CAMERA_FPS], videoSize: [this.webcam.video.videoWidth, this.webcam.video.videoHeight],
      inferenceInput: [this.launch.infer.width, this.launch.infer.height], resolutionMode: this.lite ? 'lite' : 'normal',
      cameraFps: this.webcam.cameraFps, renderFps: this.renderFps, loopFps: this.loopFps, lite: this.lite, shadows: this.renderer.renderer.shadowMap.enabled, quality: this.renderer.quality, theme: this.scene.lighting.theme,
      poseAge: this.tracker.poseCapturedAt ? performance.now() - this.tracker.poseCapturedAt : 0,
      handAge: this.tracker.handCapturedAt ? performance.now() - this.tracker.handCapturedAt : 0,
      delegates: this.tracker.delegates, delegateMode: this.launch.delegate, requestedDelegates: this.tracker.requestedDelegates, backendNotes: this.tracker.backendNotes,
      gpuProbe: this.tracker.workerMode ? this.tracker.gpu.worker : this.tracker.gpu.main, mainGpuProbe: this.tracker.gpu.main, gpuScope: this.tracker.workerMode ? 'worker' : 'main-thread',
      playerLock: { state: this.playerLock.state, detected: this.playerLock.detected, shoulderWidth: this.playerLock.profile?.shoulderWidth ?? 0, takeovers: this.playerLock.takeovers },
      maxPoses: this.tracker.numPoses, pose: this.lastPose, hands: this.lastHands,
      steering: this.steering.value, verticalInput: this.control.verticalInput, turbo: this.flight.turbo, overdrive: this.flight.overdrive, boostEnergy: this.flight.boostEnergy, boostLevel: this.flight.boostLevel,
      trackingValid: this.control.trackingValid, bodyValid: this.steering.bodyValid, handValid: this.steering.hand.valid, handConfidence: this.steering.hand.confidence,
      selectedHand: this.steering.hand.selected, gesture: this.steering.hand.gesture, altitude: this.flight.altitude, speed: this.flight.speed, peakSpeed: this.flight.peakSpeed,
      position: this.flight.position.toArray(), distance: this.flight.distance, rings: this.scoring.rings, score: this.scoring.score, streak: this.scoring.streak, multiplier: this.scoring.multiplier, orbs: this.scoring.orbs,
      timer: this.timer.elapsed, recovery: this.recoveryReason, fps: this.renderer.renderer.info.render.calls,
      pixelRatio: this.renderer.renderer.getPixelRatio(), canvas: [this.renderer.canvas.width, this.renderer.canvas.height], debug: this.debug.visible,
    };
  }
}
