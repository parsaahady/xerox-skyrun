import * as THREE from 'three';
import { RaceCourse, RING_COUNT, RING_RADIUS, ACCEPT_RADIUS } from './RaceCourse';
import { ringCrossingDetail } from './RingGate';
import type { RingGate } from './RingGate';
import { gradeRingOffset } from './RaceState';
import type { RingGrade } from './RaceState';
import { getTextures } from '../environment/Textures';

export type RingEvent = 'ring' | 'orb' | 'miss' | 'early-finish' | 'finish-outside' | 'finish' | null;

export interface CheckpointHitDetail {
  type: RingEvent;
  grade?: RingGrade;
  offset?: number;
  accuracy?: number;
  isGold?: boolean;
  gateIndex?: number;
}

interface SparkBurst {
  mesh: THREE.Points;
  velocities: Float32Array;
  age: number;
  life: number;
}

interface EnergyOrb {
  position: THREE.Vector3;
  baseY: number;
  phase: number;
  mesh: THREE.Group;
  collected: boolean;
}

export class Checkpoints {
  readonly group = new THREE.Group();
  readonly points: THREE.Vector3[] = [];
  readonly rings: THREE.Group[] = [];
  readonly gates: RingGate[] = [];
  readonly finishGate: RingGate;
  readonly finishGroup = new THREE.Group();
  readonly orbs: EnergyOrb[] = [];

  /** Arcade Flow (default true): missing a ring keeps flying smoothly instead of freezing/teleporting. */
  flowMode = true;
  index = 0;
  collectedCount = 0;
  score = 0;
  completed = false;
  lastEvent: RingEvent = null;
  lastDetail: CheckpointHitDetail = { type: null };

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
      const spec = course.ringSpecs[i];
      const point = course.sample(distance, new THREE.Vector3());
      const gate: RingGate = {
        id: i + 1,
        order: i + 1,
        distance,
        position: point.clone(),
        basePosition: point.clone(),
        normal: new THREE.Vector3(0, 0, 1),
        radius: ACCEPT_RADIUS,
        collected: false,
        missed: false,
        kind: spec?.kind ?? 'normal',
        moveAxis: spec?.moveAxis ?? null,
        moveAmp: spec?.moveAmp ?? 0,
        moveSpeed: spec?.moveSpeed ?? 0,
        movePhase: spec?.movePhase ?? 0,
      };
      this.points.push(gate.position);
      this.gates.push(gate);
      this.rings.push(this.ring(gate, i));
    }

    const p = course.sample(course.length, new THREE.Vector3());
    this.finishGate = {
      id: RING_COUNT + 1,
      order: RING_COUNT + 1,
      distance: course.length,
      position: p,
      normal: new THREE.Vector3(0, 0, 1),
      radius: 7.0,
      collected: false,
    };
    this.finish(p);

    // Floating Bonus Energy Orbs between rings!
    const orbCoords = course.orbPositions();
    for (let i = 0; i < orbCoords.length; i++) {
      const pos = orbCoords[i];
      const orbGroup = this.createOrbMesh(pos);
      this.orbs.push({ position: pos.clone(), baseY: pos.y, phase: i * .9, mesh: orbGroup, collected: false });
      this.group.add(orbGroup);
    }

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

  private createOrbMesh(pos: THREE.Vector3) {
    const g = new THREE.Group();
    g.position.copy(pos);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(.72, 0),
      new THREE.MeshStandardMaterial({ color: '#fff2a6', emissive: '#ffbe42', emissiveIntensity: 1.5, roughness: .2, metalness: .3 }),
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.12, .06, 6, 24),
      new THREE.MeshBasicMaterial({ color: '#80f8de', transparent: true, opacity: .7 }),
    );
    g.add(core, halo);
    return g;
  }

  private ring(gate: RingGate, i: number) {
    const isGold = gate.kind === 'gold';
    const tex = getTextures();
    const g = new THREE.Group();
    g.position.copy(gate.position);
    g.name = `ring-${i + 1}`;

    const mat = new THREE.MeshStandardMaterial({
      color: isGold ? '#ffe48a' : '#87ffe5',
      map: tex.ringTech,
      emissive: isGold ? '#ffb338' : '#47f1c5',
      emissiveIntensity: isGold ? 1.7 : 1.5,
      roughness: .25,
      metalness: .35,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, isGold ? .2 : .16, 10, 64), mat);
    ring.name = 'checkpoint-ring';
    g.add(ring);

    const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.09, isGold ? .48 : .38, .09), mat, 16);
    ticks.name = 'checkpoint-ticks';
    const dummy = new THREE.Object3D();
    for (let n = 0; n < 16; n++) {
      const a = n / 16 * Math.PI * 2;
      dummy.position.set(Math.sin(a) * (RING_RADIUS + .38), Math.cos(a) * (RING_RADIUS + .38), 0);
      dummy.rotation.z = -a;
      dummy.updateMatrix();
      ticks.setMatrixAt(n, dummy.matrix);
    }
    g.add(ticks);

    // Subtle inner bullseye target ring indicating the PERFECT center zone!
    const bullseye = new THREE.Mesh(
      new THREE.TorusGeometry(RING_RADIUS * .34, .045, 6, 40),
      new THREE.MeshBasicMaterial({ color: isGold ? '#fff0a8' : '#b8fff0', transparent: true, opacity: .34, depthWrite: false }),
    );
    bullseye.name = 'bullseye-zone';
    g.add(bullseye);

    const labelText = isGold ? `★ ${String(i + 1).padStart(2, '0')} ×2` : String(i + 1).padStart(2, '0');
    const label = this.label(labelText, isGold ? '#ffe388' : '#baffee');
    label.position.y = RING_RADIUS + 1.0;
    if (isGold) label.scale.set(5.4, 2.4, 1);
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
    c.font = 'bold 68px Arial';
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
    const tex = getTextures();
    const mat = new THREE.MeshStandardMaterial({ color: '#ffe083', map: tex.ringTech, emissive: '#ffad3a', emissiveIntensity: 1.5, roughness: .22, metalness: .3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, .26, 10, 72), mat);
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
    const cTex = new THREE.CanvasTexture(checker);
    cTex.colorSpace = THREE.SRGBColorSpace;
    for (const side of [-1, 1]) {
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.5), new THREE.MeshBasicMaterial({ map: cTex, side: THREE.DoubleSide }));
      flag.position.set(side * 6.8, 4, 0);
      this.finishGroup.add(flag);
    }
    this.group.add(this.finishGroup);
  }

  reset() {
    this.index = 0;
    this.collectedCount = 0;
    this.score = 0;
    this.completed = false;
    this.lastEvent = null;
    this.lastDetail = { type: null };
    this.time = 0;
    this.flash = 0;
    this.course.sample(0, this.previous);
    this.gates.forEach((g, i) => {
      g.collected = false;
      g.missed = false;
      if (g.basePosition) g.position.copy(g.basePosition);
      this.rings[i].position.copy(g.position);
      this.rings[i].visible = true;
    });
    this.finishGate.collected = false;
    this.orbs.forEach(o => {
      o.collected = false;
      o.mesh.visible = true;
      o.position.y = o.baseY;
      o.mesh.position.copy(o.position);
    });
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
    this.lastDetail = { type: null };

    // Animate moving rings smoothly!
    for (let i = 0; i < this.gates.length; i++) {
      const g = this.gates[i];
      if (g.moveAxis && g.basePosition && !g.collected) {
        const delta = Math.sin(this.time * (g.moveSpeed ?? 1) + (g.movePhase ?? 0)) * (g.moveAmp ?? 0);
        g.position.copy(g.basePosition);
        if (g.moveAxis === 'x') g.position.x += delta;
        else g.position.y += delta;
        this.rings[i].position.copy(g.position);
      }
    }

    // Animate floating Energy Orbs & check pickup
    let pickedOrb = false;
    for (let i = 0; i < this.orbs.length; i++) {
      const orb = this.orbs[i];
      if (orb.collected) continue;
      orb.position.y = orb.baseY + Math.sin(this.time * 2.8 + orb.phase) * .45;
      orb.mesh.position.copy(orb.position);
      orb.mesh.children[0].rotation.y = this.time * 2.4 + orb.phase;
      orb.mesh.children[0].rotation.x = this.time * 1.3;
      orb.mesh.children[1].rotation.z = -this.time * 1.8;
      if (active && !this.completed && position.distanceTo(orb.position) <= 3.4) {
        orb.collected = true;
        orb.mesh.visible = false;
        this.effect(orb.position, '#ffe284', 1.4, 12);
        pickedOrb = true;
      }
    }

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
      const bullseye = r.children[2] as THREE.Mesh | undefined;
      const material = mesh.material as THREE.MeshStandardMaterial;
      const isGold = this.gates[i].kind === 'gold';
      if (i === this.index) {
        material.emissiveIntensity = (isGold ? 2.1 : 1.9) + Math.sin(this.time * 4.5) * .45;
        mesh.scale.setScalar(1 + Math.sin(this.time * 4.5) * .025);
        if (ticks) ticks.rotation.z = this.time * (isGold ? 1.1 : .7);
        if (bullseye) (bullseye.material as THREE.MeshBasicMaterial).opacity = .42 + Math.sin(this.time * 5) * .12;
      } else if (i < this.index) {
        material.emissiveIntensity = .2;
        mesh.scale.setScalar(1);
        if (bullseye) (bullseye.material as THREE.MeshBasicMaterial).opacity = .06;
      } else {
        material.emissiveIntensity = isGold ? 1.1 : .7;
        mesh.scale.setScalar(1);
        if (bullseye) (bullseye.material as THREE.MeshBasicMaterial).opacity = .2;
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
      const cross = ringCrossingDetail(this.previous, position, gate, this.intersection);
      if (cross.status === 'inside') {
        gate.collected = true;
        const gateIdx = this.index;
        this.index++;
        this.collectedCount++;
        this.score += 100;
        this.flash = .75;
        const grade = gradeRingOffset(cross.offset, gate.radius);
        const accuracy = Math.max(0, Math.min(1, 1 - cross.offset / gate.radius));
        const isGold = gate.kind === 'gold';
        this.effect(gate.position, isGold || grade === 'PERFECT' ? '#ffe48a' : '#9affea');
        this.lastEvent = 'ring';
        this.lastDetail = { type: 'ring', grade, offset: cross.offset, accuracy, isGold, gateIndex: gateIdx };
      } else if (cross.status === 'outside') {
        if (this.flowMode) {
          gate.missed = true;
          this.index++;
        }
        this.lastEvent = 'miss';
        this.lastDetail = { type: 'miss' };
      }
    }

    const finish = ringCrossingDetail(this.previous, position, this.finishGate, this.intersection);
    if (finish.status) {
      if (!this.flowMode && this.collectedCount < RING_COUNT) {
        this.lastEvent = 'early-finish';
        this.lastDetail = { type: 'early-finish' };
      } else if (finish.status === 'inside' || this.flowMode) {
        this.completed = true;
        this.finishGate.collected = true;
        this.effect(this.finishGate.position, '#ffe48a', RING_RADIUS * 1.25, 28);
        this.lastEvent = 'finish';
        this.lastDetail = { type: 'finish' };
      } else {
        this.lastEvent = 'finish-outside';
        this.lastDetail = { type: 'finish-outside' };
      }
    }

    if (!this.lastEvent && pickedOrb) {
      this.lastEvent = 'orb';
      this.lastDetail = { type: 'orb' };
    }

    this.previous.copy(position);
    return this.lastEvent;
  }

  private effect(p: THREE.Vector3, color: string, radius = RING_RADIUS, count = 20) {
    const flash = new THREE.Mesh(
      new THREE.TorusGeometry(radius, .12, 6, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, depthWrite: false }),
    );
    flash.position.copy(p);
    this.group.add(flash);
    this.flashes.push(flash);

    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const r = radius * .92;
      positions[i * 3] = Math.cos(angle) * r;
      positions[i * 3 + 1] = Math.sin(angle) * r;
      positions[i * 3 + 2] = 0;
      const speed = 4.5 + (i % 3) * 2.4;
      velocities[i * 3] = Math.cos(angle) * speed;
      velocities[i * 3 + 1] = Math.sin(angle) * speed;
      velocities[i * 3 + 2] = -3 - (i % 4) * 1.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color, size: .7, transparent: true, opacity: .95, depthWrite: false });
    const mesh = new THREE.Points(geo, mat);
    mesh.position.copy(p);
    this.group.add(mesh);
    this.bursts.push({ mesh, velocities, age: 0, life: .58 });
  }

  get next() { return this.index < RING_COUNT ? this.gates[this.index].position : this.finishGate.position; }
  get remaining() { return Math.max(0, RING_COUNT - this.index); }
  get flashTime() { return this.flash; }
}
