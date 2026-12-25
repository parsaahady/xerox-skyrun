import * as THREE from 'three';
import { heightAt, riverX, riverWidth } from './Terrain';
import { getTextures } from './Textures';
import { random } from '../game/math';
import { batchStatic } from '../game/Batch';

const mat = (color: string, roughness = .92, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function roofGeometry(w: number, d: number, h: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(0, h);
  shape.lineTo(w / 2, 0);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}

function cabin(x: number, z: number, scale: number, rotation: number, variant: number, lite: boolean) {
  const tex = getTextures();
  const g = new THREE.Group();
  g.position.set(x, heightAt(x, z), z);
  g.rotation.y = rotation;
  g.scale.setScalar(scale);

  const wood = mat(variant % 2 ? '#c29972' : '#d6b087', .88, {
    map: tex.woodAlbedo,
    bumpMap: lite ? undefined : tex.woodBump,
    bumpScale: .08,
  });
  const dark = mat('#4f3f30', .92, { map: tex.woodAlbedo });
  const roof = mat(variant % 3 === 0 ? '#687e82' : '#8d5b49', .85, {
    map: tex.roofAlbedo,
    bumpMap: lite ? undefined : tex.roofBump,
    bumpScale: .1,
  });
  const glass = mat('#ffe8b6', .18, {
    map: tex.windowGlow,
    emissive: '#ffbe66',
    emissiveIntensity: .38,
    metalness: .15,
  });
  const trim = mat('#e2d2a4', .85);

  g.add(box(4, 2.8, 5, wood, 0, 1.4, 0));
  g.add(box(4.2, .3, 5.2, dark, 0, .15, 0));
  const r = new THREE.Mesh(roofGeometry(4.8, 5.8, 1.9), roof);
  r.position.y = 2.8;
  r.castShadow = true;
  g.add(r);
  for (let i = 0; i < 8; i++) g.add(box(.05, .06, 5.85, dark, -2.3 + i * .66, 2.85 + Math.sin((i / 7) * Math.PI) * 1.8, 0));
  g.add(box(.8, 1.7, .12, dark, 0, .95, 2.56));
  g.add(box(.08, 1.7, .14, trim, .45, .95, 2.6));
  for (const xx of [-1.25, 1.25]) {
    g.add(box(.85, .9, .12, trim, xx, 1.65, 2.56));
    g.add(box(.67, .72, .14, glass, xx, 1.65, 2.64));
  }
  g.add(box(.6, 1.3, .65, dark, 1.2, 4, -1.3));
  g.add(box(4.7, .22, 1.4, wood, 0, .2, 3));
  for (const xx of [-2, 2]) g.add(box(.12, 2.2, .12, trim, xx, 1.3, 3.3));
  g.add(box(4.6, .15, 1.6, roof, 0, 2.4, 3));
  for (let i = 0; i < 6; i++) g.add(box(4, .055, .06, dark, 0, .4 + i * .38, 2.52));
  return g;
}

export class Structures {
  readonly group = new THREE.Group();
  readonly pads: { position: THREE.Vector3; mesh: THREE.Group; name: string }[] = [];

  constructor(lite = false) {
    const rand = random(321);
    const tex = getTextures();
    const houses = [[29, -14, 1.1, .25], [39, -23, 1.3, -.3], [47, -35, .9, .1], [26, -34, .85, .3], [44, -9, 1.15, -.5], [55, -18, .8, .4], [33, -48, 1.05, -.1]];
    houses.forEach(([x, z, s, r], i) => this.group.add(cabin(x, z, s, r, i, lite)));
    this.addRoad();
    this.addBridge(-26, lite);
    this.addBridge(72, lite);
    this.addPad(23, 28, 'LAUNCH PAD');
    this.addPad(42, -32, 'VILLAGE PAD');
    this.addPad(-28, -66, 'LAKE PAD');

    const fenceMat = mat('#a68b62', .9, { map: tex.woodAlbedo });
    for (let i = 0; i < 15; i++) {
      const x = 20 + i * 2, z = -7;
      const p = box(.13, 1.1, .13, fenceMat, x, heightAt(x, z) + .55, z);
      this.group.add(p);
      if (i < 14) this.group.add(box(2, .1, .1, fenceMat, x + 1, heightAt(x, z) + .8, z));
    }
    const crateMat = mat('#c8ae74', .88, { map: tex.woodAlbedo });
    for (let i = 0; i < 9; i++) {
      const x = 34 + rand() * 20, z = -42 - rand() * 6;
      const g = box(.7, .7, .7, crateMat, x, heightAt(x, z) + .35, z);
      this.group.add(g);
    }
    batchStatic(this.group);
  }

  private addRoad() {
    const tex = getTextures();
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 100; i++) {
      const z = 35 - i * .85, x = 23 + Math.sin(i * .035) * 12 + Math.max(0, -z) * .12;
      pts.push(new THREE.Vector3(x, heightAt(x, z) + .05, z));
    }
    const vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next.x - prev.x, dz = next.z - prev.z, len = Math.hypot(dx, dz);
      const nx = -dz / len * 1.3, nz = dx / len * 1.3;
      vertices.push(p.x + nx, heightAt(p.x + nx, p.z) + .08, p.z + nz, p.x - nx, heightAt(p.x - nx, p.z) + .08, p.z - nz);
      uvs.push(0, i / 100, 1, i / 100);
      if (i < pts.length - 1) { const a = i * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    const road = new THREE.Mesh(g, mat('#d5c4a2', .96, { map: tex.roadAlbedo }));
    road.receiveShadow = true;
    this.group.add(road);
  }

  private addBridge(z: number, lite: boolean) {
    const tex = getTextures();
    const x = riverX(z), w = riverWidth(z) * 2 + 5, g = new THREE.Group();
    g.position.set(x, 3.8, z);
    const wood = mat('#b69268', .88, { map: tex.woodAlbedo, bumpMap: lite ? undefined : tex.woodBump, bumpScale: .07 });
    const dark = mat('#5b4b36', .92, { map: tex.woodAlbedo });
    g.add(box(w, .35, 3, wood));
    for (let i = 0; i < Math.ceil(w / .6); i++) g.add(box(.05, .06, 3, dark, -w / 2 + i * .6, .21, 0));
    for (const zz of [-1.5, 1.5]) {
      for (let i = 0; i < Math.ceil(w / 3); i++) g.add(box(.14, 1.3, .14, dark, -w / 2 + i * 3, .65, zz));
      g.add(box(w, .12, .12, wood, 0, 1.3, zz));
    }
    for (const xx of [-w / 2 + 1, w / 2 - 1]) for (const zz of [-1, 1]) g.add(box(.4, 3.8, .4, dark, xx, -1.8, zz));
    this.group.add(g);
  }

  private addPad(x: number, z: number, name: string) {
    const g = new THREE.Group(), y = heightAt(x, z) + .25;
    g.position.set(x, y, z);
    g.userData.dynamic = true;
    const base = mat('#34474b', .65, { metalness: .25 }), edge = mat('#8de8d9', .35, { emissive: '#4de4c8', emissiveIntensity: .4 });
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, .35, 48), base);
    platform.receiveShadow = true;
    g.add(platform);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, .065, 6, 64), new THREE.MeshBasicMaterial({ color: '#8effe1' }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = .2;
    g.add(ring);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#34474b'; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#b9f7e6'; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(128, 128, 100, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 22; ctx.beginPath(); ctx.moveTo(85, 75); ctx.lineTo(85, 181); ctx.moveTo(171, 75); ctx.lineTo(171, 181); ctx.moveTo(85, 128); ctx.lineTo(171, 128); ctx.stroke();
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5), new THREE.MeshStandardMaterial({ map: tex, roughness: .75 }));
    top.rotation.x = -Math.PI / 2; top.position.y = .19; g.add(top);
    for (const xx of [-3, 3]) for (const zz of [-3, 3]) g.add(box(.18, .3, .18, edge, xx, .3, zz));
    batchStatic(g);
    this.group.add(g);
    this.pads.push({ position: new THREE.Vector3(x, y + .3, z), mesh: g, name });
  }
}
