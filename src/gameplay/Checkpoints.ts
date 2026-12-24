import * as THREE from 'three';
import { RaceCourse, RING_COUNT, RING_RADIUS, ACCEPT_RADIUS } from './RaceCourse';
import { ringCrossing } from './RingGate';
import type { RingGate } from './RingGate';

export type RingEvent = 'ring' | 'miss' | 'early-finish' | 'finish-outside' | 'finish' | null;
export class Checkpoints {
  readonly group = new THREE.Group();
  readonly points: THREE.Vector3[] = [];
  readonly rings: THREE.Group[] = [];
  readonly gates: RingGate[] = [];
  readonly finishGate: RingGate;
  readonly finishGroup = new THREE.Group();
  index = 0; score = 0; completed = false; lastEvent: RingEvent = null;
  private time = 0; private previous = new THREE.Vector3(); private intersection = new THREE.Vector3(); private flash = 0; private readonly flashes: THREE.Mesh[] = [];
  constructor(readonly course = new RaceCourse()) {
    for (let i = 0; i < RING_COUNT; i++) {
      const distance = course.ringDistances[i], point = course.sample(distance, new THREE.Vector3());
      const gate: RingGate = { id: i + 1, order: i + 1, distance, position: point, normal: new THREE.Vector3(0, 0, 1), radius: ACCEPT_RADIUS, collected: false };
      this.points.push(point); this.gates.push(gate); this.rings.push(this.ring(point, i));
    }
    const p = course.sample(course.length, new THREE.Vector3());
    this.finishGate = { id: RING_COUNT + 1, order: RING_COUNT + 1, distance: course.length, position: p, normal: new THREE.Vector3(0, 0, 1), radius: 6.5, collected: false };
    this.finish(p);
  }
  private ring(p: THREE.Vector3, i: number) {
    const g = new THREE.Group(); g.position.copy(p); g.name = `ring-${i + 1}`;
    const mat = new THREE.MeshStandardMaterial({ color: '#87ffe5', emissive: '#47f1c5', emissiveIntensity: 1.5, roughness: .3, metalness: .25 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, .13, 8, 64), mat); ring.name = 'checkpoint-ring'; g.add(ring);
    const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(.07, .34, .07), mat, 16); const dummy = new THREE.Object3D();
    for (let n = 0; n < 16; n++) { const a = n / 16 * Math.PI * 2; dummy.position.set(Math.sin(a) * (RING_RADIUS + .32), Math.cos(a) * (RING_RADIUS + .32), 0); dummy.rotation.z = -a; dummy.updateMatrix(); ticks.setMatrixAt(n, dummy.matrix); } g.add(ticks);
    const label = this.label(String(i + 1).padStart(2, '0'), '#baffee'); label.position.y = RING_RADIUS + .9; g.add(label);
    this.group.add(g); return g;
  }
  private label(text: string, color: string) {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128; const c = canvas.getContext('2d')!; c.fillStyle = color; c.font = 'bold 76px Arial'; c.textAlign = 'center'; c.shadowColor = '#063b37'; c.shadowBlur = 14; c.fillText(text, 128, 90);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })); label.scale.set(4.2, 2.1, 1); return label;
  }
  private finish(p: THREE.Vector3) {
    this.finishGroup.position.copy(p); this.finishGroup.name = 'finish-gate';
    const mat = new THREE.MeshStandardMaterial({ color: '#ffe083', emissive: '#ffad3a', emissiveIntensity: 1.3, roughness: .25 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, .22, 8, 72), mat); this.finishGroup.add(ring);
    const label = this.label('FINISH', '#ffe084'); label.position.y = 8; label.scale.set(8, 4, 1); this.finishGroup.add(label);
    const checker = document.createElement('canvas'); checker.width = checker.height = 128; const c = checker.getContext('2d')!;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { c.fillStyle = (x + y) % 2 ? '#162d35' : '#fff0c3'; c.fillRect(x * 16, y * 16, 16, 16); }
    const tex = new THREE.CanvasTexture(checker); tex.colorSpace = THREE.SRGBColorSpace;
    for (const side of [-1, 1]) { const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.5), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })); flag.position.set(side * 6.8, 4, 0); this.finishGroup.add(flag); }
    this.group.add(this.finishGroup);
  }
  reset() { this.index = 0; this.score = 0; this.completed = false; this.lastEvent = null; this.time = 0; this.flash = 0; this.course.sample(0, this.previous); this.gates.forEach(g => g.collected = false); this.finishGate.collected = false; this.rings.forEach(r => r.visible = true); this.flashes.forEach(f => { this.group.remove(f); f.geometry.dispose(); (f.material as THREE.Material).dispose(); }); this.flashes.length = 0; }
  setPrevious(position: THREE.Vector3) { this.previous.copy(position); }
  update(dt: number, position: THREE.Vector3, active: boolean): RingEvent {
    this.time += dt; this.flash = Math.max(0, this.flash - dt); this.lastEvent = null;
    this.rings.forEach((r, i) => { const material = (r.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial; material.emissiveIntensity = i === this.index ? 1.5 + Math.sin(this.time * 2.5) * .3 : i < this.index ? .25 : .65; r.children[0].scale.setScalar(i === this.index ? 1 + Math.sin(this.time * 2.5) * .015 : 1); });
    for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]; f.scale.multiplyScalar(1 + dt * 2); (f.material as THREE.MeshBasicMaterial).opacity -= dt * 1.5; if ((f.material as THREE.MeshBasicMaterial).opacity <= 0) { this.group.remove(f); f.geometry.dispose(); (f.material as THREE.Material).dispose(); this.flashes.splice(i, 1); } }
    if (!active || this.completed) { this.previous.copy(position); return null; }
    if (this.index < this.gates.length) {
      const gate = this.gates[this.index]; const result = ringCrossing(this.previous, position, gate, this.intersection);
      if (result === 'inside') { gate.collected = true; this.index++; this.score += 100; this.flash = .7; this.effect(gate.position); this.lastEvent = 'ring'; }
      else if (result === 'outside') this.lastEvent = 'miss';
    }
    const finish = ringCrossing(this.previous, position, this.finishGate, this.intersection);
    if (finish) {
      if (this.index < RING_COUNT) this.lastEvent = 'early-finish';
      else if (finish === 'inside') { this.completed = true; this.finishGate.collected = true; this.effect(this.finishGate.position); this.lastEvent = 'finish'; }
      else this.lastEvent = 'finish-outside';
    }
    this.previous.copy(position); return this.lastEvent;
  }
  private effect(p: THREE.Vector3) { const flash = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, .07, 6, 48), new THREE.MeshBasicMaterial({ color: '#b9ffec', transparent: true, opacity: .8, depthWrite: false })); flash.position.copy(p); this.group.add(flash); this.flashes.push(flash); }
  get next() { return this.index < RING_COUNT ? this.points[this.index] : this.finishGate.position; }
  get remaining() { return RING_COUNT - this.index; }
  get flashTime() { return this.flash; }
}
