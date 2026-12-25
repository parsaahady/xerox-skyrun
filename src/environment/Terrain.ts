import * as THREE from 'three';
import { fbm, smoothstep } from '../game/math';

export const WORLD_SIZE = 280;
export const riverX = (z: number) => 8 * Math.sin(z * .029) + 5 * Math.sin(z * .064);
export const riverWidth = (z: number) => 4.8 + 8 * Math.exp(-Math.pow((z + 64) / 22, 2));
export const waterY = (z: number) => 1.3 + 9 * (1 - smoothstep(-100, -88, z));

export function heightAt(x: number, z: number) {
  const d = Math.abs(x - riverX(z));
  const width = riverWidth(z);
  const hills = smoothstep(15, 105, d) * (22 + 12 * fbm(x * .017, z * .017));
  const detail = fbm(x * .045, z * .045) * 2.6 + Math.sin(x * .12 + z * .055) * .65;
  const base = 3.2 + detail + hills + smoothstep(-80, -150, -z) * 6;
  const river = waterY(z) - .8;
  const bank = smoothstep(width - 1, width + 8, d);
  return river + (base - river) * bank;
}

function terrainTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d')!; const image = ctx.createImageData(128, 128);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = 180 + Math.random() * 65;
    image.data[i] = n; image.data[i + 1] = n; image.data[i + 2] = n; image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(75, 75); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  constructor(lite = false) {
    const segments = lite ? 50 : 100;
    const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const pos = geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const green = new THREE.Color('#4c763e'), light = new THREE.Color('#74904a'), dark = new THREE.Color('#315d3b');
    const rock = new THREE.Color('#7d8580'), sand = new THREE.Color('#b3a67b');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z); pos.setY(i, h);
      const d = Math.abs(x - riverX(z)), w = riverWidth(z);
      const patch = fbm(x * .06, z * .06);
      c.copy(green).lerp(light, patch * .75).lerp(dark, smoothstep(.6, .95, fbm(x * .018 + 10, z * .018)) * .7);
      const slope = Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)) + Math.abs(heightAt(x, z + 1) - heightAt(x, z - 1));
      c.lerp(rock, smoothstep(1.3, 3.4, slope) * .75);
      c.lerp(sand, (1 - smoothstep(w - 1, w + 3, d)) * .9);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geometry.computeVertexNormals();
    const texture=terrainTexture();this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, map: texture, bumpMap:lite ? undefined : texture, bumpScale:.12, roughness: 1 }));
    this.mesh.receiveShadow = !lite; this.mesh.name = 'Alpine terrain';
  }
}
