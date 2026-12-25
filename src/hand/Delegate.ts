import type { DelegatePreference } from '../game/LaunchOptions';

export type Model = 'pose' | 'hand';
export type Delegate = 'GPU' | 'CPU';
export interface GpuProbe { available: boolean; vendor: string; renderer: string; software: boolean; }

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export function isSoftwareRenderer(vendor: string, renderer: string) { return SOFTWARE_RENDERER.test(`${vendor} ${renderer}`); }

/** The GPU label only proves creation succeeded. Auto mode additionally requires a hardware WebGL2 probe. */
export function chooseDelegate(preference: DelegatePreference, probe: GpuProbe): { requested: Delegate; note: string } {
  if (preference === 'CPU') return { requested: 'CPU', note: '' };
  if (preference === 'GPU') return { requested: 'GPU', note: '' };
  if (!probe.available) return { requested: 'CPU', note: 'auto: WebGL2 unavailable' };
  if (probe.software) return { requested: 'CPU', note: `auto: software GL (${probe.renderer || probe.vendor || 'unknown'})` };
  return { requested: 'GPU', note: '' };
}

export function failureNote(prefix: string, error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return `${prefix}: ${text.slice(0, 120)}`;
}
