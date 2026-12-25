import * as THREE from 'three';
import { batchStatic } from '../game/Batch';
import { getTextures } from '../environment/Textures';

const material = (color: string, metalness = .25, roughness = .4, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; return m;
}
function cylinder(radius: number, height: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), mat); m.position.set(x, y, z); m.castShadow = true; return m;
}
function arm(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), mat);
  m.position.copy(a).add(b).multiplyScalar(.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  return m;
}
function shell() {
  const s = new THREE.Shape();
  s.moveTo(-.36, -.65); s.quadraticCurveTo(-.5, -.65, -.5, -.4); s.lineTo(-.5, .4);
  s.quadraticCurveTo(-.5, .65, -.3, .65); s.lineTo(.3, .65);
  s.quadraticCurveTo(.5, .65, .5, .4); s.lineTo(.5, -.4);
  s.quadraticCurveTo(.5, -.65, .36, -.65); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: .22, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .09, bevelThickness: .08, curveSegments: 8 });
  g.rotateX(Math.PI / 2);
  return g;
}

export class Drone {
  readonly group = new THREE.Group();
  readonly rotors: THREE.Group[] = [];
  readonly leds: THREE.Mesh[] = [];
  private readonly blurDiscs: THREE.Mesh[] = [];
  private readonly thrusters: THREE.Mesh[] = [];
  private readonly trails: THREE.Mesh[] = [];
  private motorSpeed = 0;
  private turboGlow = 0;
  private pulseTime = 0;

  constructor() {
    const tex = getTextures();
    const carbon = material('#354d59', .58, .3, { map: tex.carbonAlbedo, bumpMap: tex.carbonBump, bumpScale: .04 });
    const white = material('#d8e9e9', .38, .28);
    const cyan = material('#65f3dc', .4, .22, { emissive: '#3becc9', emissiveIntensity: .35 });
    const black = material('#0a1822', .35, .3);
    const silver = material('#9db0b8', .85, .22);

    const body = new THREE.Mesh(shell(), white); body.position.y = .18; body.castShadow = true; this.group.add(body);
    this.group.add(box(.65, .08, .8, carbon, 0, .29, .05));
    this.group.add(box(.3, .045, .3, cyan, 0, .34, -.1));
    for (const xx of [-.25, .25]) {
      this.group.add(box(.08, .03, .32, cyan, xx, .35, -.4));
      this.group.add(box(.1, .04, .3, black, xx, .35, .35));
    }

    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#152530'; ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#65f3dc'; ctx.lineWidth = 3; ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = '#c8ffef'; ctx.font = 'bold 46px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('XEROX', 128, 62);
    ctx.font = '18px sans-serif'; ctx.fillText('S K Y R U N  /  0 2', 128, 96);
    const labelTex = new THREE.CanvasTexture(canvas); labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(.65, .32), new THREE.MeshStandardMaterial({ map: labelTex, roughness: .42, metalness: .2 }));
    label.rotation.x = -Math.PI / 2; label.position.set(0, .355, .2); this.group.add(label);

    const blurGeo = new THREE.CircleGeometry(.6, 24);
    blurGeo.rotateX(-Math.PI / 2);

    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const px = x * 1.02, pz = z * .84;
      this.group.add(arm(new THREE.Vector3(x * .28, .08, z * .32), new THREE.Vector3(px, .13, pz), .075, carbon));
      this.group.add(arm(new THREE.Vector3(x * .42, .16, z * .43), new THREE.Vector3(px, .2, pz), .027, cyan));
      this.group.add(cylinder(.2, .24, carbon, px, .22, pz));
      this.group.add(cylinder(.17, .06, silver, px, .37, pz));
      const guard = new THREE.Mesh(new THREE.TorusGeometry(.62, .025, 6, 40), z < 0 ? cyan : carbon);
      guard.rotation.x = Math.PI / 2; guard.position.set(px, .15, pz); this.group.add(guard);

      const rotor = new THREE.Group(); rotor.position.set(px, .43, pz); rotor.userData.dynamic = true; this.rotors.push(rotor); this.group.add(rotor);
      const shape = new THREE.Shape();
      shape.moveTo(-.07, -.06); shape.lineTo(-.55, -.12); shape.quadraticCurveTo(-.68, -.08, -.62, .02);
      shape.lineTo(-.12, .09); shape.lineTo(.07, .06); shape.lineTo(.55, .12);
      shape.quadraticCurveTo(.68, .08, .62, -.02); shape.lineTo(.12, -.09); shape.closePath();
      const blade = new THREE.Mesh(new THREE.ShapeGeometry(shape), black); blade.rotation.x = -Math.PI / 2; blade.castShadow = true;
      rotor.add(blade); rotor.add(cylinder(.07, .08, silver));

      // Spinning motion-blur disc overlay
      const discMat = new THREE.MeshBasicMaterial({ map: tex.rotorBlur, transparent: true, opacity: .35, side: THREE.DoubleSide, depthWrite: false });
      const disc = new THREE.Mesh(blurGeo, discMat);
      disc.position.set(px, .44, pz);
      disc.userData.dynamic = true;
      this.blurDiscs.push(disc);
      this.group.add(disc);

      const led = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6), new THREE.MeshBasicMaterial({ color: z < 0 ? '#81ffe1' : '#ff6c62' }));
      led.position.set(px, .3, pz + .16); led.userData.dynamic = true; this.leds.push(led); this.group.add(led);
      this.group.add(arm(new THREE.Vector3(px * .7, -.08, pz * .75), new THREE.Vector3(px * .95, -.58, pz * .95), .035, carbon));
      this.group.add(arm(new THREE.Vector3(px * .95, -.58, pz * .95), new THREE.Vector3(px * .95, -.6, pz * .95 + .35), .04, carbon));
    }

    // Dynamic rear turbo thruster glow cones + stretched afterburner ribbon trails
    const thrusterGeo = new THREE.ConeGeometry(.16, 1.05, 10, 1, true);
    thrusterGeo.rotateX(Math.PI / 2);
    thrusterGeo.translate(0, 0, .52);
    const trailGeo = new THREE.PlaneGeometry(.24, 3.2);
    trailGeo.rotateX(-Math.PI / 2);
    trailGeo.translate(0, 0, 1.6);

    for (const xx of [-.24, .24]) {
      const mat = new THREE.MeshBasicMaterial({ color: '#78ffe6', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const cone = new THREE.Mesh(thrusterGeo, mat);
      cone.position.set(xx, .16, .66);
      cone.userData.dynamic = true;
      this.thrusters.push(cone);
      this.group.add(cone);

      const tMat = new THREE.MeshBasicMaterial({ color: '#78ffe6', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const trail = new THREE.Mesh(trailGeo, tMat);
      trail.position.set(xx * 3.8, .16, .88);
      trail.userData.dynamic = true;
      this.trails.push(trail);
      this.group.add(trail);
    }

    const gimbal = new THREE.Group(); gimbal.position.set(0, -.28, -.66);
    gimbal.add(box(.26, .22, .2, carbon));
    const lens = cylinder(.1, .18, black, 0, -.02, -.13); lens.rotation.x = Math.PI / 2; gimbal.add(lens);
    const glass = cylinder(.075, .02, material('#39a9b0', .85, .08), 0, -.02, -.23); glass.rotation.x = Math.PI / 2; gimbal.add(glass);
    this.group.add(gimbal);

    batchStatic(this.group);
    this.group.scale.setScalar(1.25);
  }

  /** throttle: 0 (normal) -> 1 (boost) -> 1.5 (ring afterburner overdrive!) */
  update(dt: number, throttle: number, active: boolean) {
    this.pulseTime += dt;
    this.motorSpeed = THREE.MathUtils.damp(this.motorSpeed, active ? 24 + Math.abs(throttle) * 34 : 8, 5, dt);
    this.rotors.forEach((r, i) => r.rotation.y += dt * this.motorSpeed * (i % 2 ? 1 : -1));
    const discAlpha = active ? Math.min(.78, .28 + Math.abs(throttle) * .42) : .12;
    for (const d of this.blurDiscs) (d.material as THREE.MeshBasicMaterial).opacity = discAlpha;

    const targetGlow = active ? Math.min(1.5, Math.max(0, throttle)) : 0;
    this.turboGlow = THREE.MathUtils.damp(this.turboGlow, targetGlow, 11, dt);
    const overdrive = this.turboGlow > 1.05;
    const flicker = .92 + Math.sin(this.pulseTime * 48) * .08;

    for (const cone of this.thrusters) {
      cone.visible = this.turboGlow > .02;
      if (cone.visible) {
        cone.scale.set(.85 + this.turboGlow * .38, .85 + this.turboGlow * .38, (.55 + this.turboGlow * 1.45) * flicker);
        const m = cone.material as THREE.MeshBasicMaterial;
        m.opacity = Math.min(.9, this.turboGlow * .68);
        m.color.set(overdrive ? '#ffdc75' : '#78ffe6');
      }
    }
    for (const trail of this.trails) {
      trail.visible = this.turboGlow > .08;
      if (trail.visible) {
        trail.scale.set(.8 + this.turboGlow * .35, 1, (.4 + this.turboGlow * 1.2) * flicker);
        const m = trail.material as THREE.MeshBasicMaterial;
        m.opacity = Math.min(.55, this.turboGlow * .34);
        m.color.set(overdrive ? '#ffe284' : '#78ffe6');
      }
    }
  }
}
