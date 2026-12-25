import { icon } from './icons';
import type { Quality } from '../game/World';
import type { LightingTheme } from '../environment/Lighting';
import { DEFAULT_TRACKING_FPS, TUNING } from '../game/Tuning';
import { FORWARD_SPEED, TURBO_SPEED } from '../gameplay/RaceCourse';
import type { Sensitivity } from '../hand/TrackingTypes';

export interface SettingsData {
  bodySensitivity: Sensitivity;
  handSensitivity: Sensitivity;
  bodySmoothing: number;
  handSmoothing: number;
  trackingFps: number;
  normalSpeed: number;
  turboSpeed: number;
  invertSteering: boolean;
  arcadeFlow: boolean;
  unlimitedBoost: boolean;
  theme: LightingTheme;
  quality: Quality;
  volume: number;
  sound: boolean;
  preview: boolean;
  deviceId: string;
}

export const SETTINGS_VERSION = 3;

export const defaults: SettingsData = {
  bodySensitivity: 'medium',
  handSensitivity: 'medium',
  bodySmoothing: TUNING.input.steering.smoothing,
  handSmoothing: TUNING.input.hand.smoothing,
  trackingFps: DEFAULT_TRACKING_FPS,
  normalSpeed: FORWARD_SPEED,
  turboSpeed: TURBO_SPEED,
  invertSteering: false,
  arcadeFlow: true,
  unlimitedBoost: false,
  theme: 'alpine',
  quality: 'medium',
  volume: .3,
  sound: true,
  preview: true,
  deviceId: '',
};

const key = 'xerox-skyrun-settings';
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
const sensitivity = (v: unknown): v is Sensitivity => v === 'low' || v === 'medium' || v === 'high';
const isTheme = (v: unknown): v is LightingTheme => v === 'alpine' || v === 'sunset' || v === 'twilight';
const number = (v: unknown, min: number, max: number, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
const options = (values: string[], current: string, labels?: Record<string, string>) =>
  values.map(v => `<option value="${v}" ${v === current ? 'selected' : ''}>${labels?.[v] ?? (v[0].toUpperCase() + v.slice(1))}</option>`).join('');
const FPS_CHOICES = [15, 20, 24, 30];

export class Settings {
  data: SettingsData = { ...defaults };
  isOpen = false;
  private devices: MediaDeviceInfo[] = [];

  constructor(
    readonly root: HTMLElement,
    private onChange: (data: SettingsData, previous: SettingsData) => void,
    private onClose: () => void = () => {},
    private onRecalibrate: () => void = () => {},
  ) {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      const d = stored && typeof stored === 'object' ? stored : {};
      const legacy = typeof d.version !== 'number' || d.version < SETTINGS_VERSION;
      this.data = {
        ...defaults,
        bodySensitivity: sensitivity(d.bodySensitivity) ? d.bodySensitivity : sensitivity(d.sensitivity) ? d.sensitivity : defaults.bodySensitivity,
        handSensitivity: sensitivity(d.handSensitivity) ? d.handSensitivity : defaults.handSensitivity,
        bodySmoothing: legacy ? defaults.bodySmoothing : number(d.bodySmoothing, .02, .25, defaults.bodySmoothing),
        handSmoothing: legacy ? defaults.handSmoothing : number(d.handSmoothing, .02, .25, defaults.handSmoothing),
        trackingFps: legacy ? defaults.trackingFps : Math.round(number(d.trackingFps, 12, 30, defaults.trackingFps)),
        normalSpeed: legacy ? defaults.normalSpeed : number(d.normalSpeed, 5, 13, defaults.normalSpeed),
        turboSpeed: legacy ? defaults.turboSpeed : number(d.turboSpeed, 11, 20, defaults.turboSpeed),
        invertSteering: typeof d.invertSteering === 'boolean' ? d.invertSteering : defaults.invertSteering,
        arcadeFlow: typeof d.arcadeFlow === 'boolean' ? d.arcadeFlow : defaults.arcadeFlow,
        unlimitedBoost: typeof d.unlimitedBoost === 'boolean' ? d.unlimitedBoost : defaults.unlimitedBoost,
        theme: isTheme(d.theme) ? d.theme : defaults.theme,
        quality: d.quality === 'low' || d.quality === 'medium' || d.quality === 'high' ? d.quality : defaults.quality,
        volume: number(d.volume, 0, 1, defaults.volume),
        sound: typeof d.sound === 'boolean' ? d.sound : defaults.sound,
        preview: typeof d.preview === 'boolean' ? d.preview : defaults.preview,
        deviceId: typeof d.deviceId === 'string' ? d.deviceId : defaults.deviceId,
      };
      if (legacy && Object.keys(d).length) this.save();
    } catch {
      /* Storage is optional. */
    }
  }

  save() {
    try { localStorage.setItem(key, JSON.stringify({ ...this.data, version: SETTINGS_VERSION })); } catch { /* Optional persistence. */ }
  }

  change(next: Partial<SettingsData>) {
    const previous = { ...this.data };
    this.data = { ...this.data, ...next };
    this.save();
    this.onChange(this.data, previous);
  }

  open(devices: MediaDeviceInfo[] = []) {
    this.devices = devices;
    this.isOpen = true;
    const modal = this.root.querySelector<HTMLElement>('#modal-root')!;
    modal.classList.add('open');
    const fpsOptions = FPS_CHOICES.includes(this.data.trackingFps) ? FPS_CHOICES : [...FPS_CHOICES, this.data.trackingFps].sort((a, b) => a - b);

    modal.innerHTML = `<div class="modal-backdrop"></div>
      <section class="modal settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="modal-heading">
          <div><span class="eyebrow">MAKE IT YOURS / 02</span><h2 id="settings-title">Settings<span>.</span></h2></div>
          <button class="icon-button close-modal" aria-label="Close settings">${icon('close', 22)}</button>
        </div>
        <div class="settings-grid">
          <div class="setting-section">
            <h3>${icon('hand', 18)} BODY FLIGHT + FIST BOOST</h3>
            <label class="select-label">Shoulder steer sensitivity<select id="bodySensitivity">${options(['low', 'medium', 'high'], this.data.bodySensitivity)}</select></label>
            <label class="select-label">Body height sensitivity<select id="handSensitivity">${options(['low', 'medium', 'high'], this.data.handSensitivity)}</select></label>
            <label class="range-label"><span>Steering smoothing <output id="bodySmoothing-value">${Math.round(this.data.bodySmoothing * 1000)} ms</output></span><input type="range" id="bodySmoothing" min=".02" max=".25" step=".01" value="${this.data.bodySmoothing}"></label>
            <label class="range-label"><span>Height smoothing <output id="handSmoothing-value">${Math.round(this.data.handSmoothing * 1000)} ms</output></span><input type="range" id="handSmoothing" min=".02" max=".25" step=".01" value="${this.data.handSmoothing}"></label>
            <label class="select-label">Tracking target FPS<select id="trackingFps">${fpsOptions.map(n => `<option value="${n}" ${n === this.data.trackingFps ? 'selected' : ''}>${n} FPS</option>`).join('')}</select></label>
            <label class="toggle-row"><span>Invert left / right</span><input type="checkbox" id="invertSteering" ${this.data.invertSteering ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Continuous Arcade Flow (no stop on miss)</span><input type="checkbox" id="arcadeFlow" ${this.data.arcadeFlow ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Unlimited Boost Energy</span><input type="checkbox" id="unlimitedBoost" ${this.data.unlimitedBoost ? 'checked' : ''}></label>
            <button class="secondary-button compact" id="recalibrate">${icon('reset', 16)} RECALIBRATE</button>
          </div>
          <div class="setting-section">
            <h3>${icon('sliders', 18)} WORLD &amp; EXPERIENCE</h3>
            <label class="select-label">Atmosphere Theme<select id="theme">${options(['alpine', 'sunset', 'twilight'], this.data.theme, { alpine: 'Alpine Day', sunset: 'Golden Sunset', twilight: 'Neon Twilight' })}</select></label>
            <label class="range-label"><span>Normal speed <output id="normalSpeed-value">${this.data.normalSpeed} m/s</output></span><input type="range" id="normalSpeed" min="5" max="13" step=".5" value="${this.data.normalSpeed}"></label>
            <label class="range-label"><span>Turbo speed <output id="turboSpeed-value">${this.data.turboSpeed} m/s</output></span><input type="range" id="turboSpeed" min="11" max="20" step=".5" value="${this.data.turboSpeed}"></label>
            <label class="select-label">Graphics<select id="quality">${options(['low', 'medium', 'high'], this.data.quality)}</select></label>
            <label class="select-label">Camera<select id="deviceId"><option value="">Default camera</option>${devices.map(d => `<option value="${escape(d.deviceId)}" ${d.deviceId === this.data.deviceId ? 'selected' : ''}>${escape(d.label || 'Camera')}</option>`).join('')}</select></label>
            <label class="toggle-row"><span>Camera preview</span><input type="checkbox" id="preview" ${this.data.preview ? 'checked' : ''}></label>
            <label class="toggle-row"><span>Sound</span><input type="checkbox" id="sound" ${this.data.sound ? 'checked' : ''}></label>
            <label class="range-label"><span>Volume <output id="volume-value">${Math.round(this.data.volume * 100)}%</output></span><input type="range" id="volume" min="0" max="1" step=".05" value="${this.data.volume}"></label>
          </div>
        </div>
        <div class="modal-footer">
          <button class="text-button" id="reset-settings">${icon('reset', 17)} Restore defaults</button>
          <button class="primary-button compact close-modal">DONE ${icon('check', 17)}</button>
        </div>
      </section>`;

    modal.querySelectorAll('.close-modal,.modal-backdrop').forEach(el => el.addEventListener('click', () => this.close()));
    for (const id of ['bodySensitivity', 'handSensitivity'] as const) {
      modal.querySelector(`#${id}`)!.addEventListener('change', e => this.change({ [id]: (e.target as HTMLSelectElement).value as Sensitivity }));
    }
    modal.querySelector('#theme')!.addEventListener('change', e => this.change({ theme: (e.target as HTMLSelectElement).value as LightingTheme }));
    modal.querySelector('#quality')!.addEventListener('change', e => this.change({ quality: (e.target as HTMLSelectElement).value as Quality }));
    modal.querySelector('#trackingFps')!.addEventListener('change', e => this.change({ trackingFps: Number((e.target as HTMLSelectElement).value) }));
    modal.querySelector('#deviceId')!.addEventListener('change', e => this.change({ deviceId: (e.target as HTMLSelectElement).value }));
    for (const id of ['preview', 'sound', 'invertSteering', 'arcadeFlow', 'unlimitedBoost'] as const) {
      modal.querySelector(`#${id}`)!.addEventListener('change', e => this.change({ [id]: (e.target as HTMLInputElement).checked }));
    }
    for (const id of ['bodySmoothing', 'handSmoothing', 'normalSpeed', 'turboSpeed', 'volume'] as const) {
      modal.querySelector(`#${id}`)!.addEventListener('input', e => {
        const value = Number((e.target as HTMLInputElement).value);
        modal.querySelector(`#${id}-value`)!.textContent = id === 'volume'
          ? `${Math.round(value * 100)}%`
          : id.endsWith('Smoothing')
            ? `${Math.round(value * 1000)} ms`
            : `${value} m/s`;
        this.change({ [id]: value });
      });
    }
    modal.querySelector('#reset-settings')!.addEventListener('click', () => { this.change({ ...defaults }); this.open(this.devices); });
    modal.querySelector('#recalibrate')!.addEventListener('click', () => { this.close(); this.onRecalibrate(); });
  }

  setDevices(devices: MediaDeviceInfo[]) {
    this.devices = devices;
    const select = this.root.querySelector<HTMLSelectElement>('#deviceId');
    if (!select) return;
    select.innerHTML = '<option value="">Default camera</option>' + devices.map(d => `<option value="${escape(d.deviceId)}">${escape(d.label || 'Camera')}</option>`).join('');
    select.value = this.data.deviceId;
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    const modal = this.root.querySelector<HTMLElement>('#modal-root')!;
    modal.classList.remove('open');
    modal.innerHTML = '';
    this.onClose();
  }
}
