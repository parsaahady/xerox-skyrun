import { Renderer } from './Renderer';
import { GameScene } from './Scene';
import { Drone } from '../drone/Drone';
import { FlightController } from '../drone/FlightController';
import { DroneCamera } from '../drone/DroneCamera';
import { Webcam } from '../hand/Webcam';
import { PoseTracker } from '../hand/PoseTracker';
import { SteeringController } from '../hand/Steering';
import type { PosePoint } from '../hand/Steering';
import { Checkpoints } from '../gameplay/Checkpoints';
import { RaceTimer, calculateScore } from '../gameplay/RaceState';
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

export type Phase = 'menu' | 'calibration' | 'countdown' | 'race' | 'finished';
export class Game {
  readonly renderer: Renderer; readonly scene: GameScene; readonly drone: Drone; readonly flight: FlightController; readonly camera: DroneCamera; readonly checkpoints: Checkpoints; readonly menu: Menu; readonly hud: HUD; readonly settings: Settings; readonly webcam: Webcam; readonly tracker: PoseTracker; readonly preview: CameraPreview; readonly steering: SteeringController; readonly audio: FlightAudio; readonly timer = new RaceTimer();
  phase: Phase = 'menu'; playing = false; paused = false; trackingEnabled = false; cameraLoading = false; result: RaceResult | null = null;
  private keys = new Set<string>(); private lastTime = performance.now(); private lastRender = 0; private shadowTime = 0; private hudTime = 0; private warmupFrames = 2; private devices: MediaDeviceInfo[] = []; private resizeObserver: ResizeObserver | null = null; private countdownStart = 0; private resumeAfterCalibration = false; private wasRecovering = false; private modalKind: 'settings' | 'controls' | 'pause' | null = null; private lastPose: PosePoint[] = []; private recoveryReason = ''; private cameraGeneration = 0;
  constructor(readonly root: HTMLElement) {
    this.menu = new Menu(root, { start: () => this.start(), settings: () => this.showSettings(), controls: () => this.showControls(), camera: () => void this.toggleCamera(), preview: () => this.settings.change({ preview: !this.settings.data.preview }) });
    this.renderer = new Renderer(root.querySelector<HTMLCanvasElement>('#world')!); this.scene = new GameScene(); this.drone = new Drone(); this.scene.scene.add(this.drone.group); this.flight = new FlightController(); this.camera = new DroneCamera(); this.checkpoints = new Checkpoints(this.flight.course); this.scene.scene.add(this.checkpoints.group); this.hud = new HUD(root); this.webcam = new Webcam(); this.tracker = new PoseTracker(); this.preview = new CameraPreview(root); this.steering = new SteeringController(); this.audio = new FlightAudio(); this.settings = new Settings(root, (data, previous) => this.applySettings(data, previous), () => this.closeModal());
    this.applySettings(this.settings.data); this.steering.mode = this.settings.data.controlMode; this.resize();
    if (typeof ResizeObserver !== 'undefined') { this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(root); } window.addEventListener('resize', () => this.resize(), { passive: true });
    window.addEventListener('keydown', e => this.keydown(e)); window.addEventListener('keyup', e => this.keys.delete(e.code)); window.addEventListener('blur', () => { this.keys.clear(); if (this.phase === 'race' && !this.paused) this.pause(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.phase === 'race' && !this.paused) this.pause(); });
    root.querySelector('#keyboard-fallback')!.addEventListener('click', () => { this.steering.calibrating = false; this.steering.progress = 1; this.steering.neutral = { x: .5, shoulderWidth: .2 }; this.steering.value = 0; this.beginCountdown(); });
    root.querySelector('#calibration-cancel')!.addEventListener('click', () => this.mainMenu());
    setInterval(() => { if (this.trackingEnabled && this.webcam.stream) void this.tracker.update(this.webcam.video); }, 66);
    setTimeout(() => root.querySelector('#loading')!.classList.add('finished'), 350); requestAnimationFrame(this.loop);
    (window as Window & { __SKYRUN__?: Game }).__SKYRUN__ = this;
  }
  private resize() { const w = this.root.clientWidth || innerWidth, h = this.root.clientHeight || innerHeight; this.renderer.resize(w, h); this.camera.resize(w, h); }
  private applySettings(data: SettingsData, previous?: SettingsData) {
    if (data.quality !== this.renderer.quality) this.setQuality(data.quality); else { this.renderer.setQuality(data.quality); this.scene.lighting.setQuality(data.quality); }
    this.audio.setVolume(data.volume); this.audio.setSound(data.sound); this.preview.setVisible(data.preview); this.steering.sensitivity = data.sensitivity;
    if (data.controlMode !== this.steering.mode) { this.steering.setMode(data.controlMode); if (this.phase === 'race') { this.resumeAfterCalibration = true; this.phase = 'calibration'; this.playing = false; this.paused = true; this.timer.pause(); this.showCalibration(); } }
    if (previous && previous.deviceId !== data.deviceId && this.webcam.stream) void this.toggleCamera(true);
  }
  setQuality(q: SettingsData['quality']) { this.scene.world.setQuality(q); this.renderer.setQuality(q); this.scene.lighting.setQuality(q); }
  start() {
    this.closeModal(); this.phase = 'calibration'; this.playing = false; this.paused = false; this.resumeAfterCalibration = false; this.result = null; this.keys.clear(); this.flight.reset(); this.checkpoints.reset(); this.timer.reset(); this.steering.reset(); this.steering.mode = this.settings.data.controlMode; this.steering.sensitivity = this.settings.data.sensitivity; this.steering.beginCalibration(); this.menu.setPlaying(false); this.root.dataset.state = 'calibration'; this.showCalibration(); this.audio.start();
    if (!this.webcam.stream && !this.cameraLoading) void this.toggleCamera(true);
  }
  private showCalibration() { const el = this.root.querySelector<HTMLElement>('#calibration')!; el.hidden = false; this.root.querySelector<HTMLElement>('#calibration-title')!.textContent = 'وسط تصویر بایست.'; this.root.querySelector<HTMLElement>('#calibration-subtitle')!.textContent = this.settings.data.controlMode === 'hand' ? 'Show your shoulders and move your right wrist to the center.' : 'Stand comfortably in front of the camera.'; this.root.querySelector<HTMLElement>('#calibration-progress')!.style.width = '0%'; this.root.querySelector<HTMLElement>('#countdown')!.hidden = true; this.root.querySelector<HTMLElement>('#keyboard-fallback')!.hidden = false; }
  private beginCountdown() { this.phase = 'countdown'; this.countdownStart = performance.now(); this.root.querySelector<HTMLElement>('#calibration-title')!.textContent = 'عالیه! آماده پرواز شو.'; this.root.querySelector<HTMLElement>('#calibration-subtitle')!.textContent = 'Get ready. Forward flight is automatic.'; this.root.querySelector<HTMLElement>('#calibration-progress')!.style.width = '100%'; this.root.querySelector<HTMLElement>('#countdown')!.hidden = false; this.root.querySelector<HTMLElement>('#countdown')!.textContent = '3'; this.root.querySelector<HTMLElement>('#keyboard-fallback')!.hidden = true; }
  startRace() { this.phase = 'race'; this.playing = true; this.paused = false; this.root.dataset.state = 'playing'; this.root.querySelector<HTMLElement>('#calibration')!.hidden = true; this.menu.setPlaying(true); this.camera.snap(this.flight); this.checkpoints.setPrevious(this.flight.position); if (this.resumeAfterCalibration) this.timer.resume(); else this.timer.start(); this.resumeAfterCalibration = false; this.hud.update(this.flight, this.checkpoints, this.camera.camera, 0); }
  private async toggleCamera(force = false) {
    if (this.cameraLoading) { if (!force) { this.stopCamera(); return; } this.cameraGeneration++; this.webcam.stop(); this.tracker.close(); this.cameraLoading = false; }
    if (this.webcam.stream && !force) { this.stopCamera(); return; }
    const generation = ++this.cameraGeneration; this.cameraLoading = true; this.preview.status('CONNECTING');
    try { this.webcam.stop(); this.tracker.close(); this.trackingEnabled = false; await this.webcam.start(this.settings.data.deviceId); if (generation !== this.cameraGeneration) return; this.preview.attach(this.webcam.video); this.preview.status('LOADING'); this.devices = await this.webcam.devices(); await this.tracker.init(); if (generation !== this.cameraGeneration) return; this.trackingEnabled = true; this.preview.setEnabled(true); this.preview.status('READY', true); }
    catch (e) { if (generation !== this.cameraGeneration) return; const message = e instanceof Error ? e.message : String(e); this.stopCamera(); this.preview.status('OFFLINE'); this.menu.toast(message.includes('Permission') || message.includes('denied') ? 'Camera permission denied. Keyboard fallback is available.' : message.includes('NotFound') ? 'No webcam found. Keyboard fallback is available.' : `Camera unavailable. ${message.slice(0, 70)}`); if (this.phase === 'calibration') this.root.querySelector<HTMLElement>('#calibration-subtitle')!.textContent = 'Camera unavailable. Allow access or use the keyboard.'; }
    finally { if (generation === this.cameraGeneration) this.cameraLoading = false; }
  }
  private stopCamera() { this.cameraGeneration++; this.cameraLoading = false; this.webcam.stop(); this.tracker.close(); this.trackingEnabled = false; this.preview.reset(); this.steering.value = 0; }
  private showControls() { if (this.phase === 'race') { this.paused = true; this.timer.pause(); } this.modalKind = 'controls'; controls(this.root, () => this.closeModal()); }
  private showSettings() { if (this.phase === 'race') { this.paused = true; this.timer.pause(); } this.modalKind = 'settings'; this.settings.open(this.devices); void this.webcam.devices().then(devices => { if (devices.length) { this.devices = devices; if (this.settings.isOpen) this.settings.setDevices(devices); } }).catch(() => {}); }
  private closeModal() { if (this.settings.isOpen) { this.settings.close(); return; } const modal = this.root.querySelector<HTMLElement>('#modal-root')!; modal.classList.remove('open'); modal.innerHTML = ''; this.modalKind = null; if (this.phase === 'race' && this.paused) { this.paused = false; this.timer.resume(); } }
  private pause() { if (this.phase !== 'race' || this.paused) return; this.paused = true; this.timer.pause(); this.modalKind = 'pause'; const modal = this.root.querySelector<HTMLElement>('#modal-root')!; modal.classList.add('open'); modal.innerHTML = `<div class="modal-backdrop"></div><section class="modal pause-modal" role="dialog" aria-modal="true"><div class="modal-heading"><div><span class="eyebrow">TAKE A BREATH</span><h2>Race paused<span>.</span></h2></div></div><p>Your sky will be right here.</p><button class="primary-button" id="resume">RESUME ${icon('play',18)}</button><div class="pause-actions"><button class="secondary-button compact" id="pause-settings">SETTINGS</button><button class="secondary-button compact" id="pause-controls">HOW TO PLAY</button></div><button class="text-button" id="return-menu">${icon('home',16)} MAIN MENU</button></section>`; modal.querySelector('#resume')!.addEventListener('click', () => this.closeModal()); modal.querySelector('#pause-settings')!.addEventListener('click', () => this.showSettings()); modal.querySelector('#pause-controls')!.addEventListener('click', () => this.showControls()); modal.querySelector('#return-menu')!.addEventListener('click', () => this.mainMenu()); modal.querySelector('.modal-backdrop')!.addEventListener('click', () => this.closeModal()); }
  mainMenu() { this.phase = 'menu'; this.playing = false; this.paused = false; this.result = null; this.keys.clear(); this.timer.reset(); this.flight.reset(); this.checkpoints.reset(); this.steering.reset(); this.closeModal(); this.menu.setPlaying(false); this.root.dataset.state = 'menu'; this.root.querySelector<HTMLElement>('#calibration')!.hidden = true; this.root.querySelector<HTMLElement>('#recovery')!.hidden = true; this.root.querySelector<HTMLElement>('#race-message')!.classList.remove('visible'); this.stopCamera(); }
  private finishRace() { if (this.phase !== 'race') return; this.timer.stop(); this.flight.velocity.set(0, 0, 0); this.flight.lateralVelocity = 0; this.phase = 'finished'; this.playing = false; this.paused = false; this.result = calculateScore(this.checkpoints.index, this.timer.elapsed); this.root.dataset.state = 'finished'; this.audio.chime(); this.menu.raceMessage('FINISH!', 1700); results(this.root, this.result, () => this.start(), () => this.mainMenu()); }
  private keydown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) { if (e.code === 'Escape') { e.preventDefault(); this.closeModal(); } return; }
    if (e.code === 'Escape') { e.preventDefault(); if (this.phase === 'finished') return; if (this.root.querySelector('#modal-root')!.classList.contains('open')) this.closeModal(); else if (this.phase === 'race') this.pause(); else if (this.phase === 'calibration' || this.phase === 'countdown') this.mainMenu(); return; }
    if (this.phase !== 'race' || this.paused || this.modalKind) return;
    if (['ArrowLeft','ArrowRight','KeyA','KeyD'].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
  }
  private keyboard() { return (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0); }
  private pose(now: number) { return this.trackingEnabled && this.tracker.ready && (this.tracker.lastSeen === 0 || now - this.tracker.lastSeen < 1000) ? this.tracker.landmarks : []; }
  private loop = (now: number) => {
    requestAnimationFrame(this.loop); const rawDt = Math.max((now - this.lastTime) / 1000, .0001), dt = Math.min(rawDt, .05); this.lastTime = now; if (this.warmupFrames > 0) this.warmupFrames--; else this.renderer.adapt(rawDt * 1000);
    const points = this.pose(now); this.lastPose = points; this.preview.draw(points);
    if (this.phase === 'calibration') { this.steering.update(points, now, dt); const progress = this.root.querySelector<HTMLElement>('#calibration-progress')!; progress.style.width = `${this.steering.progress * 100}%`; if (this.steering.neutral && !this.steering.calibrating) this.beginCountdown(); }
    if (this.phase === 'countdown') { const remaining = Math.min(3, 3 - Math.floor((now - this.countdownStart) / 1000)); this.root.querySelector<HTMLElement>('#countdown')!.textContent = String(Math.max(1, remaining)); if (remaining <= 0) this.startRace(); }
    let input = 0;
    if (this.phase === 'race' && !this.paused) { if (this.trackingEnabled) input = this.steering.update(points, now, dt); const keyboard = this.keyboard(); if (keyboard) input = keyboard; if (this.trackingEnabled) this.preview.status(points.length ? 'TRACKING' : 'TRACKING LOST', points.length > 0); }
    const active = this.phase === 'race' && !this.paused; this.wasRecovering = this.flight.recovering; this.flight.update(dt, input, active);
    if (this.wasRecovering && !this.flight.recovering) { this.checkpoints.setPrevious(this.flight.position); this.recoveryReason = ''; }
    if (this.flight.collision && !this.wasRecovering) { this.recoveryReason = this.flight.collision; this.menu.raceMessage('SAFE RECOVERY · RINGS PRESERVED', 1600); }
    this.root.querySelector<HTMLElement>('#recovery')!.hidden = !this.flight.recovering;
    this.drone.group.visible = true; this.drone.group.position.copy(this.flight.position); this.drone.group.rotation.set(this.flight.pitch, this.flight.yaw, this.flight.roll); if (this.phase === 'menu') this.drone.group.position.y += Math.sin(now * .0015) * .12;
    this.drone.update(dt, 0, active && !this.flight.recovering); this.camera.update(dt, this.flight, this.phase === 'menu'); this.scene.update(dt, this.camera.camera.position);
    const event = this.checkpoints.update(dt, this.flight.position, active && !this.flight.recovering);
    if (event === 'ring') { this.audio.chime(); this.menu.raceMessage('+100', 1100); this.flight.checkpoint(this.checkpoints.index - 1); }
    if (event === 'miss') { this.menu.raceMessage('RING MISSED · TRY AGAIN', 1800); this.flight.recover(); }
    if (event === 'early-finish') { this.menu.raceMessage('COLLECT ALL RINGS FIRST!', 2300); this.flight.recover(); }
    if (event === 'finish-outside') { this.menu.raceMessage('FINISH MISSED · TRY AGAIN', 1800); this.flight.recover(); }
    if (event === 'finish') this.finishRace();
    this.audio.update(this.flight.speed, active && !this.flight.recovering); this.shadowTime += dt; if (this.shadowTime > .2) { this.shadowTime = 0; if (active) this.renderer.renderer.shadowMap.needsUpdate = true; }
    if (!this.cameraLoading || now - this.lastRender > (this.renderer.software ? 700 : 120)) { this.renderer.render(this.scene.scene, this.camera.camera); this.lastRender = now; }
    this.hudTime += dt; if (this.hudTime > .08) { this.hudTime = 0; if (this.phase === 'race' || this.phase === 'finished') this.hud.update(this.flight, this.checkpoints, this.camera.camera, this.timer.elapsed); }
  };
  get diagnostics() { return { phase: this.phase, paused: this.paused, tracking: this.trackingEnabled, camera: !!this.webcam.stream, worker: this.tracker.workerMode, ready: this.tracker.ready, error: this.tracker.error, latency: this.tracker.latency, pose: this.lastPose, steering: this.steering.value, position: this.flight.position.toArray(), distance: this.flight.distance, rings: this.checkpoints.index, score: this.checkpoints.score, timer: this.timer.elapsed, recovery: this.recoveryReason, fps: this.renderer.renderer.info.render.calls, pixelRatio: this.renderer.renderer.getPixelRatio(), canvas: [this.renderer.canvas.width, this.renderer.canvas.height] }; }
}
