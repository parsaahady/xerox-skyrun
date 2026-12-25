import * as THREE from 'three';
import { random } from '../game/math';

export interface ProceduralTextures {
  terrainAlbedo: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  roofAlbedo: THREE.CanvasTexture;
  roofBump: THREE.CanvasTexture;
  barkAlbedo: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  roadAlbedo: THREE.CanvasTexture;
  carbonAlbedo: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  ringTech: THREE.CanvasTexture;
  windowGlow: THREE.CanvasTexture;
  rotorBlur: THREE.CanvasTexture;
}

let cached: ProceduralTextures | null = null;

function makeCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, repeatX = 1, repeatY = 1, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx && typeof ctx.fillRect === 'function') draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function getTextures(): ProceduralTextures {
  if (cached) return cached;

  // 1. Terrain organic grass / soil micro-texture + bump
  const terrainAlbedo = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(101);
    ctx.fillStyle = '#c8d0be';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      const x = rand() * w, y = rand() * h, s = 2 + rand() * 7;
      const shade = Math.floor(175 + rand() * 70);
      ctx.fillStyle = `rgba(${shade - 10},${shade + 6},${shade - 16},0.28)`;
      ctx.fillRect(x, y, s, s * (0.4 + rand()));
    }
    // Fine grass blades & pebbles
    ctx.lineWidth = 1;
    for (let i = 0; i < 650; i++) {
      const x = rand() * w, y = rand() * h;
      const g = Math.floor(165 + rand() * 75);
      ctx.strokeStyle = `rgba(${g - 18},${g + 12},${g - 24},0.35)`;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - .5) * 4, y - 3 - rand() * 5);
      ctx.stroke();
    }
  }, 56, 56, true);

  const terrainBump = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(102);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) {
      const x = rand() * w, y = rand() * h, r = 1 + rand() * 4;
      const v = Math.floor(70 + rand() * 145);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 56, 56, false);

  // 2. Timber planks (cabins & bridges)
  const woodAlbedo = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(201);
    ctx.fillStyle = '#b9936a';
    ctx.fillRect(0, 0, w, h);
    const planks = 8, ph = h / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      const tone = Math.floor(-18 + rand() * 36);
      ctx.fillStyle = `rgb(${178 + tone},${140 + tone},${100 + Math.floor(tone * .7)})`;
      ctx.fillRect(0, y, w, ph - 2);
      // Wood grain streaks
      for (let g = 0; g < 18; g++) {
        const gy = y + rand() * (ph - 2);
        ctx.strokeStyle = `rgba(72,46,24,${.08 + rand() * .16})`;
        ctx.lineWidth = .8 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(w * .33, gy + (rand() - .5) * 4, w * .66, gy + (rand() - .5) * 4, w, gy);
        ctx.stroke();
      }
      // Plank seam
      ctx.fillStyle = 'rgba(42,28,16,0.55)';
      ctx.fillRect(0, y + ph - 2, w, 2);
    }
  }, 2, 2, true);

  const woodBump = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(202);
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, w, h);
    const planks = 8, ph = h / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      for (let g = 0; g < 14; g++) {
        const v = Math.floor(110 + rand() * 65);
        ctx.fillStyle = `rgba(${v},${v},${v},0.3)`;
        ctx.fillRect(0, y + rand() * (ph - 2), w, 1.5);
      }
      ctx.fillStyle = '#202020';
      ctx.fillRect(0, y + ph - 2, w, 2);
    }
  }, 2, 2, false);

  // 3. Roof shingles
  const roofAlbedo = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(301);
    ctx.fillStyle = '#949c9e';
    ctx.fillRect(0, 0, w, h);
    const rows = 10, cols = 8, rh = h / rows, cw = w / cols;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cw * .5);
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + offset, y = r * rh;
        const v = Math.floor(125 + rand() * 48);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
        ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        ctx.fillStyle = 'rgba(20,25,30,0.45)';
        ctx.fillRect(x, y + rh - 2, cw, 2);
      }
    }
  }, 2, 2, true);

  const roofBump = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#b0b0b0';
    ctx.fillRect(0, 0, w, h);
    const rows = 10, cols = 8, rh = h / rows, cw = w / cols;
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cw * .5);
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + offset, y = r * rh;
        ctx.fillStyle = '#303030';
        ctx.fillRect(x, y + rh - 3, cw, 3);
        ctx.fillRect(x, y, 2, rh);
      }
    }
  }, 2, 2, false);

  // 4. Pine bark
  const barkAlbedo = makeCanvas(128, 256, (ctx, w, h) => {
    const rand = random(401);
    ctx.fillStyle = '#6c5842';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const x = rand() * w, y = rand() * h, bw = 2 + rand() * 5, bh = 18 + rand() * 55;
      const dark = rand() > .45;
      ctx.fillStyle = dark ? 'rgba(46,34,24,0.45)' : 'rgba(136,112,86,0.32)';
      ctx.fillRect(x, y, bw, bh);
    }
  }, 1, 2, true);

  // 5. Alpine granite rock
  const rockAlbedo = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(501);
    ctx.fillStyle = '#929b97';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 450; i++) {
      const x = rand() * w, y = rand() * h, rw = 6 + rand() * 26, rh = 4 + rand() * 14;
      const v = Math.floor(110 + rand() * 95);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 2},0.28)`;
      ctx.fillRect(x, y, rw, rh);
    }
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = 'rgba(42,50,48,0.28)';
      ctx.lineWidth = 1 + rand() * 1.5;
      ctx.beginPath();
      const x = rand() * w, y = rand() * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - .5) * 45, y + (rand() - .5) * 28);
      ctx.stroke();
    }
  }, 2, 2, true);

  const rockBump = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(502);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 550; i++) {
      const v = Math.floor(45 + rand() * 170);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(rand() * w, rand() * h, 5 + rand() * 20, 3 + rand() * 12);
    }
  }, 2, 2, false);

  // 6. Gravelly dirt road
  const roadAlbedo = makeCanvas(256, 256, (ctx, w, h) => {
    const rand = random(601);
    ctx.fillStyle = '#b7a685';
    ctx.fillRect(0, 0, w, h);
    // Tire / trail tracks
    ctx.fillStyle = 'rgba(128,108,78,0.22)';
    ctx.fillRect(w * .18, 0, w * .16, h);
    ctx.fillRect(w * .66, 0, w * .16, h);
    for (let i = 0; i < 900; i++) {
      const v = Math.floor(135 + rand() * 85);
      ctx.fillStyle = `rgba(${v},${v - 12},${v - 28},0.35)`;
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 4, 2 + rand() * 4);
    }
  }, 1, 14, true);

  // 7. Authentic 2×2 diagonal carbon-fiber weave for the drone
  const carbonAlbedo = makeCanvas(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#15222a';
    ctx.fillRect(0, 0, w, h);
    const cell = 8;
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        const phase = ((x / cell) + (y / cell)) % 2 === 0;
        const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        if (phase) {
          grad.addColorStop(0, '#2a3d48');
          grad.addColorStop(.5, '#192933');
          grad.addColorStop(1, '#0e1920');
        } else {
          grad.addColorStop(0, '#121f27');
          grad.addColorStop(.5, '#243742');
          grad.addColorStop(1, '#15232b');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cell - .5, cell - .5);
      }
    }
  }, 4, 4, true);

  const carbonBump = makeCanvas(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#606060';
    ctx.fillRect(0, 0, w, h);
    const cell = 8;
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        const bright = ((x / cell) + (y / cell)) % 2 === 0;
        ctx.fillStyle = bright ? '#c8c8c8' : '#424242';
        ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      }
    }
  }, 4, 4, false);

  // 8. Sci-fi tech chevrons for glowing rings
  const ringTech = makeCanvas(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#d4fff5';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(12,68,72,0.42)';
    for (let x = 0; x < w; x += 32) {
      ctx.fillRect(x, 0, 6, h);
      ctx.fillRect(x + 14, h * .28, 10, h * .44);
    }
  }, 8, 1, true);

  // 9. Warm cabin window glass with subtle frame
  const windowGlow = makeCanvas(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w * .5, h * .55, 8, w * .5, h * .5, w * .7);
    g.addColorStop(0, '#fff2c4');
    g.addColorStop(.6, '#f2b866');
    g.addColorStop(1, '#8c6642');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4a3829';
    ctx.fillRect(w * .46, 0, w * .08, h);
    ctx.fillRect(0, h * .46, w, h * .08);
  }, 1, 1, true);

  // 10. Spinning rotor motion-blur disc
  const rotorBlur = makeCanvas(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, r = w * .48;
    const g = ctx.createRadialGradient(cx, cy, r * .12, cx, cy, r);
    g.addColorStop(0, 'rgba(140,255,232,0.05)');
    g.addColorStop(.55, 'rgba(140,255,232,0.18)');
    g.addColorStop(.88, 'rgba(195,255,244,0.42)');
    g.addColorStop(1, 'rgba(128,248,222,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }, 1, 1, true);

  cached = {
    terrainAlbedo, terrainBump,
    woodAlbedo, woodBump,
    roofAlbedo, roofBump,
    barkAlbedo,
    rockAlbedo, rockBump,
    roadAlbedo,
    carbonAlbedo, carbonBump,
    ringTech, windowGlow, rotorBlur,
  };
  return cached;
}
