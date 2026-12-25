import * as THREE from 'three';
import { batchStatic } from '../game/Batch';

const material = (color: string, metalness = .25, roughness = .4) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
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
  private readonly thrusters: THREE.Mesh[] = [];
  private motorSpeed = 0;
  private turboGlow = 0;

  constructor() {
    const carbon = material('#172832', .6, .32), white = material('#d3e4e4', .3, .35), cyan = material('#65f3dc', .4, .25), black = material('#07121b', .3, .3), silver = material('#8b9ca4', .8, .25);
    const body = new THREE.Mesh(shell(), white); body.position.y = .18; body.castShadow = true; this.group.add(body);
    this.group.add(box(.65, .08, .8, carbon, 0, .29, .05));
    this.group.add(box(.3, .045, .3, cyan, 0, .34, -.1));
    for (const xx of [-.25, .25]) {
      this.group.add(box(.08, .03, .32, cyan, xx, .35, -.4));
      this.group.add(box(.1, .04, .3, black, xx, .35, .35));
    }

    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#172832'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#bff9e9'; ctx.font = 'bold 46px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('XEROX', 128, 62);
    ctx.font = '18px sans-serif'; ctx.fillText('S K Y R U N  /  0 1', 128, 96);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(.65, .32), new THREE.MeshStandardMaterial({ map: tex, roughness: .5 }));
    label.rotation.x = -Math.PI / 2; label.position.set(0, .355, .2); this.group.add(label);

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

      const led = new THREE.Mesh(new THREE.SphereGeometry(.055, 8, 6), new THREE.MeshBasicMaterial({ color: z < 0 ? '#81ffe1' : '#ff6c62' }));
      led.position.set(px, .3, pz + .16); led.userData.dynamic = true; this.leds.push(led); this.group.add(led);
      this.group.add(arm(new THREE.Vector3(px * .7, -.08, pz * .75), new THREE.Vector3(px * .95, -.58, pz * .95), .035, carbon));
      this.group.add(arm(new THREE.Vector3(px * .95, -.58, pz * .95), new THREE.Vector3(px * .95, -.6, pz * .95 + .35), .04, carbon));
    }

    // Dynamic rear turbo thruster glow cones (excluded from static batching).
    const thrusterGeo = new THREE.ConeGeometry(.14, .9, 10, 1, true);
    thrusterGeo.rotateX(Math.PI / 2);
    thrusterGeo.translate(0, 0, .45);
    for (const xx of [-.24, .24]) {
      const mat = new THREE.MeshBasicMaterial({ color: '#78ffe6', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const cone = new THREE.Mesh(thrusterGeo, mat);
      cone.position.set(xx, .16, .66);
      cone.userData.dynamic = true;
      this.thrusters.push(cone);
      this.group.add(cone);
    }

    const gimbal = new THREE.Group(); gimbal.position.set(0, -.28, -.66);
    gimbal.add(box(.26, .22, .2, carbon));
    const lens = cylinder(.1, .18, black, 0, -.02, -.13); lens.rotation.x = Math.PI / 2; gimbal.add(lens);
    const glass = cylinder(.075, .02, material('#39a9b0', .8, .08), 0, -.02, -.23); glass.rotation.x = Math.PI / 2; gimbal.add(glass);
    this.group.add(gimbal);

    batchStatic(this.group);
    this.group.scale.setScalar(1.25);
  }

  update(dt: number, throttle: number, active: boolean) {
    this.motorSpeed = THREE.MathUtils.damp(this.motorSpeed, active ? 24 + Math.abs(throttle) * 32 : 8, 5, dt);
    this.rotors.forEach((r, i) => r.rotation.y += dt * this.motorSpeed * (i % 2 ? 1 : -1));
    this.turboGlow = THREE.MathUtils.damp(this.turboGlow, active && throttle > 0 ? 1 : 0, 12, dt);
    for (const cone of this.thrusters) {
      cone.visible = this.turboGlow > .02;
      if (cone.visible) {
        cone.scale.set(.85 + this.turboGlow * .4, .85 + this.turboGlow * .4, .5 + this.turboGlow * 1.45);
        (cone.material as THREE.MeshBasicMaterial).opacity = this.turboGlow * .72;
      }
    }
  }
}
