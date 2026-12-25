import * as THREE from 'three';
import { RaceCourse, RING_COUNT, RING_RADIUS, ACCEPT_RADIUS } from './RaceCourse';
import { ringCrossing } from './RingGate';
import type { RingGate } from './RingGate';

export type RingEvent = 'ring' | 'miss' | 'early-finish' | 'finish-outside' | 'finish' | null;

interface SparkBurst {
  mesh: THREE.Points;
  velocities: Float32Array;
  age: number;
  life: number;
}

export class Checkpoints {
  readonly group = new THREE.Group();
  readonly points: THREE.Vector3[] = [];
  readonly rings: THREE.Group[] = [];
  readonly gates: RingGate[] = [];
  readonly finishGate: RingGate;
  readonly finishGroup = new THREE.Group();
  index = 0;
  score = 0;
  completed = false;
  lastEvent: RingEvent = null;

  private time = 0;
  private previous = new THREE.Vector3();
  private intersection = new THREE.Vector3();
  private flash = 0;
  private readonly flashes: THREE.Mesh[] = [];
  private readonly bursts: SparkBurst[] = [];
  private readonly guideDots: THREE.InstancedMesh;
  private readonly guideDistances: number[] = [];
  private readonly guideBase: THREE.Vector3[] = [];
  private readonly guideDummy = new THREE.Object3D();

  constructor(readonly course = new RaceCourse()) {
    for (let i = 0; i < RING_COUNT; i++) {
      const distance = course.ringDistances[i];
      const point = course.sample(distance, new THREE.Vector3());
      const gate: RingGate = {
        id: i + 1,
        order: i + 1,
        distance,
        position: point,
        normal: new THREE.Vector3(0, 0, 1),
        radius: ACCEPT_RADIUS,
        collected: false,
      };
      this.points.push(point);
      this.gates.push(gate);
      this.rings.push(this.ring(point, i));
    }
    const p = course.sample(course.length, new THREE.Vector3());
    this.finishGate = {
      id: RING_COUNT + 1,
      order: RING_COUNT + 1,
      distance: course.length,
      position: p,
      normal: new THREE.Vector3(0, 0, 1),
      radius: 6.8,
      collected: false,
    };
    this.finish(p);

    // Lightweight 3D flight path beacons showing upcoming turns and climbs/dives.
    const guideGeo = new THREE.SphereGeometry(.26, 8, 6);
    const guideMat = new THREE.MeshBasicMaterial({ color: '#78fae0', transparent: true, opacity: .62, depthWrite: false });
    const count = 48;
    this.guideDots = new THREE.InstancedMesh(guideGeo, guideMat, count);
    this.guideDots.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      const d = (i + 1) / (count + 1) * course.length;
      const pos = course.sample(d, new THREE.Vector3());
      this.guideDistances.push(d);
      this.guideBase.push(pos);
      this.guideDummy.position.copy(pos);
      this.guideDummy.scale.setScalar(1);
      this.guideDummy.updateMatrix();
      this.guideDots.setMatrixAt(i, this.guideDummy.matrix);
    }
    this.guideDots.instanceMatrix.needsUpdate = true;
    this.group.add(this.guideDots);
  }

  private ring(p: THREE.Vector3, i: number) {
    const g = new THREE.Group();
    g.position.copy(p);
    g.name = `ring-${i + 1}`;
    const mat = new THREE.MeshStandardMaterial({
      color: '#87ffe5',
      emissive: '#47f1c5',
      emissiveIntensity: 1.5,
      roughness: .28,
      metalness: .25,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, .15, 8, 64), mat);
    ring.name = 'checkpoint-ring';
    g.add(ring);

    const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.08, .38, .08), mat, 16);
    ticks.name = 'checkpoint-ticks';
    const dummy = new THREE.Object3D();
    for (let n = 0; n < 16; n++) {
      const a = n / 16 * Math.PI * 2;
      dummy.position.set(Math.sin(a) * (RING_RADIUS + .35), Math.cos(a) * (RING_RADIUS + .35), 0);
      dummy.rotation.z = -a;
      dummy.updateMatrix();
      ticks.setMatrixAt(n, dummy.matrix);
    }
    g.add(ticks);

    const label = this.label(String(i + 1).padStart(2, '0'), '#baffee');
    label.position.y = RING_RADIUS + .95;
    g.add(label);
    this.group.add(g);
    return g;
  }

  private label(text: string, color: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const c = canvas.getContext('2d')!;
    c.fillStyle = color;
    c.font = 'bold 76px Arial';
    c.textAlign = 'center';
    c.shadowColor = '#063b37';
    c.shadowBlur = 14;
    c.fillText(text, 128, 90);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    label.scale.set(4.2, 2.1, 1);
    return label;
  }

  private finish(p: THREE.Vector3) {
    this.finishGroup.position.copy(p);
    this.finishGroup.name = 'finish-gate';
    const mat = new THREE.MeshStandardMaterial({ color: '#ffe083', emissive: '#ffad3a', emissiveIntensity: 1.4, roughness: .25 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, .24, 8, 72), mat);
    this.finishGroup.add(ring);
    const label = this.label('FINISH', '#ffe084');
    label.position.y = 8;
    label.scale.set(8, 4, 1);
    this.finishGroup.add(label);
    const checker = document.createElement('canvas');
    checker.width = checker.height = 128;
    const c = checker.getContext('2d')!;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      c.fillStyle = (x + y) % 2 ? '#162d35' : '#fff0c3';
      c.fillRect(x * 16, y * 16, 16, 16);
    }
    const tex = new THREE.CanvasTexture(checker);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (const side of [-1, 1]) {
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.5), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      flag.position.set(side * 6.8, 4, 0);
      this.finishGroup.add(flag);
    }
    this.group.add(this.finishGroup);
  }

  reset() {
    this.index = 0;
    this.score = 0;
    this.completed = false;
    this.lastEvent = null;
    this.time = 0;
    this.flash = 0;
    this.course.sample(0, this.previous);
    this.gates.forEach(g => g.collected = false);
    this.finishGate.collected = false;
    this.rings.forEach(r => r.visible = true);
    this.flashes.forEach(f => { this.group.remove(f); f.geometry.dispose(); (f.material as THREE.Material).dispose(); });
    this.flashes.length = 0;
    this.bursts.forEach(b => { this.group.remove(b.mesh); b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); });
    this.bursts.length = 0;
  }

  setPrevious(position: THREE.Vector3) { this.previous.copy(position); }

  update(dt: number, position: THREE.Vector3, active: boolean): RingEvent {
    this.time += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.lastEvent = null;

    const currentDist = Math.max(0, this.course.startZ - position.z);
    for (let i = 0; i < this.guideDistances.length; i++) {
      const d = this.guideDistances[i];
      const ahead = d - currentDist;
      const visible = ahead > 2 && ahead < 44;
      const pulse = visible ? (.75 + .45 * Math.sin(this.time * 6 - i * .6)) * Math.min(1, ahead / 6) * Math.min(1, (44 - ahead) / 10) : 0;
      this.guideDummy.position.copy(this.guideBase[i]);
      this.guideDummy.scale.setScalar(visible ? pulse : 0);
      this.guideDummy.updateMatrix();
      this.guideDots.setMatrixAt(i, this.guideDummy.matrix);
    }
    this.guideDots.instanceMatrix.needsUpdate = true;

    this.rings.forEach((r, i) => {
      const mesh = r.children[0] as THREE.Mesh;
      const ticks = r.children[1];
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (i === this.index) {
        material.emissiveIntensity = 1.9 + Math.sin(this.time * 4.2) * .45;
        mesh.scale.setScalar(1 + Math.sin(this.time * 4.2) * .025);
        if (ticks) ticks.rotation.z = this.time * .7;
      } else if (i < this.index) {
        material.emissiveIntensity = .2;
        mesh.scale.setScalar(1);
      } else {
        material.emissiveIntensity = .7;
        mesh.scale.setScalar(1);
      }
    });

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.scale.multiplyScalar(1 + dt * 2.6);
      (f.material as THREE.MeshBasicMaterial).opacity -= dt * 1.9;
      if ((f.material as THREE.MeshBasicMaterial).opacity <= 0) {
        this.group.remove(f);
        f.geometry.dispose();
        (f.material as THREE.Material).dispose();
        this.flashes.splice(i, 1);
      }
    }

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.group.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      const attr = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let k = 0; k < arr.length; k += 3) {
        arr[k] += b.velocities[k] * dt;
        arr[k + 1] += b.velocities[k + 1] * dt;
        arr[k + 2] += b.velocities[k + 2] * dt;
      }
      attr.needsUpdate = true;
      (b.mesh.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.age / b.life);
    }

    if (!active || this.completed) {
      this.previous.copy(position);
      return null;
    }

    if (this.index < this.gates.length) {
      const gate = this.gates[this.index];
      const result = ringCrossing(this.previous, position, gate, this.intersection);
      if (result === 'inside') {
        gate.collected = true;
        this.index++;
        this.score += 100;
        this.flash = .7;
        this.effect(gate.position, '#9affea');
        this.lastEvent = 'ring';
      } else if (result === 'outside') {
        this.lastEvent = 'miss';
      }
    }

    const finish = ringCrossing(this.previous, position, this.finishGate, this.intersection);
    if (finish) {
      if (this.index < RING_COUNT) this.lastEvent = 'early-finish';
      else if (finish === 'inside') {
        this.completed = true;
        this.finishGate.collected = true;
        this.effect(this.finishGate.position, '#ffe48a');
        this.lastEvent = 'finish';
      } else {
        this.lastEvent = 'finish-outside';
      }
    }

    this.previous.copy(position);
    return this.lastEvent;
  }

  private effect(p: THREE.Vector3, color: string) {
    const flash = new THREE.Mesh(
      new THREE.TorusGeometry(RING_RADIUS, .11, 6, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, depthWrite: false }),
    );
    flash.position.copy(p);
    this.group.add(flash);
    this.flashes.push(flash);

    const count = 18;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const r = RING_RADIUS * .92;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = Math.sin(angle) * r;
      positions[i * 3 + 2] = 0;
      const speed = 4.5 + (i % 3) * 2.2;
      velocities[i * 3] = Math.cos(angle) * speed;
      velocities[i * 3 + 1] = Math.sin(angle) * speed;
      velocities[i * 3 + 2] = -3 - (i % 4) * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color, size: .65, transparent: true, opacity: .95, depthWrite: false });
    const mesh = new THREE.Points(geo, mat);
    mesh.position.copy(p);
    this.group.add(mesh);
    this.bursts.push({ mesh, velocities, age: 0, life: .55 });
  }

  get next() { return this.index < RING_COUNT ? this.points[this.index] : this.finishGate.position; }
  get remaining() { return RING_COUNT - this.index; }
  get flashTime() { return this.flash; }
}
