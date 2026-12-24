import * as THREE from 'three';
import type { Quality } from './World';

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  quality: Quality = 'medium';
  software = false;
  private adaptive = 1; private slowFrames = 0; private goodFrames = 0; private width = 1; private height = 1;
  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    const gl = this.renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info'), name = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : ''; this.software = /swiftshader|llvmpipe|softpipe|software/i.test(name);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.08; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap; this.renderer.shadowMap.autoUpdate = false; this.renderer.shadowMap.needsUpdate = true;
    this.width = canvas.clientWidth || innerWidth; this.height = canvas.clientHeight || innerHeight; this.setQuality('medium');
  }
  setQuality(q: Quality) { this.quality = q; this.adaptive = 1; this.slowFrames = 0; this.goodFrames = 0; this.applyPixelRatio(); this.renderer.shadowMap.enabled = q !== 'low'; this.renderer.shadowMap.needsUpdate = true; }
  private applyPixelRatio() { const cap = this.quality === 'high' ? 1.5 : this.quality === 'medium' ? 1.5 : 1; this.renderer.setPixelRatio(Math.max(.65, Math.min(devicePixelRatio || 1, cap) * this.adaptive)); this.resize(this.width, this.height); }
  resize(width = this.canvas.clientWidth || innerWidth, height = this.canvas.clientHeight || innerHeight) { this.width = Math.max(1, width); this.height = Math.max(1, height); this.renderer.setSize(this.width, this.height, false); }
  adapt(frameMs: number) { if (frameMs > 42) { this.slowFrames++; this.goodFrames = 0; } else if (frameMs < 25) { this.goodFrames++; this.slowFrames = 0; } if (this.slowFrames >= 45 && this.adaptive > .7) { this.adaptive = Math.max(.7, this.adaptive - .1); this.applyPixelRatio(); this.slowFrames = 0; } if (this.goodFrames >= 600 && this.adaptive < 1) { this.adaptive = Math.min(1, this.adaptive + .1); this.applyPixelRatio(); this.goodFrames = 0; } }
  render(scene: THREE.Scene, camera: THREE.Camera) { this.renderer.render(scene, camera); }
}
