import type { DelegatePreference } from '../game/LaunchOptions';

export type Model = 'pose' | 'hand';
export type Delegate = 'GPU' | 'CPU';
export interface GpuProbe { available: boolean; vendor: string; renderer: string; software: boolean; }

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** Integrated Intel UHD/HD GPUs stall badly on ANGLE D3D11 WebGL readPixels when Three.js is rendering; WASM XNNPACK CPU is ~2× faster and keeps Three.js smooth. */
const SLOW_INTEGRATED_GPU = /intel.*(uhd|hd)\s+graphics/i;

export function isSoftwareRenderer(vendor: string, renderer: string) { return SOFTWARE_RENDERER.test(`${vendor} ${renderer}`); }
export function isSlowIntegratedGpu(vendor: string, renderer: string) { return SLOW_INTEGRATED_GPU.test(`${vendor} ${renderer}`); }

/** Auto mode picks GPU on discrete/modern GPUs, and CPU (XNNPACK SIMD) on software GL or low-power Intel UHD/HD iGPUs. */
export function chooseDelegate(preference: DelegatePreference, probe: GpuProbe): { requested: Delegate; note: string } {
  if (preference === 'CPU') return { requested: 'CPU', note: '' };
  if (preference === 'GPU') return { requested: 'GPU', note: '' };
  if (!probe.available) return { requested: 'CPU', note: 'auto: WebGL2 unavailable' };
  if (probe.software) return { requested: 'CPU', note: `auto: software GL (${probe.renderer || probe.vendor || 'unknown'})` };
  if (isSlowIntegratedGpu(probe.vendor, probe.renderer)) {
    return { requested: 'CPU', note: `auto: iGPU offload to XNNPACK CPU (${probe.renderer || probe.vendor})` };
  }
  return { requested: 'GPU', note: '' };
}

export function failureNote(prefix: string, error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return `${prefix}: ${text.slice(0, 120)}`;
}
