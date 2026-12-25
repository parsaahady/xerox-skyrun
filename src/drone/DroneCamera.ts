import * as THREE from 'three';
import type { FlightController } from './FlightController';
import { TUNING } from '../game/Tuning';

export const CAMERA_POSITION_RATE = TUNING.camera.positionRate;
export const CAMERA_LOOK_RATE = TUNING.camera.lookRate;
export const CAMERA_FOV_RATE = TUNING.camera.fovRate;

export class DroneCamera {
  readonly camera = new THREE.PerspectiveCamera(55, 1, .1, 480);
  private look = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private menuTime = 0;
  constructor() { this.camera.position.set(4, 21, 78); this.look.set(-3, 13, 5); this.camera.lookAt(this.look); }
  resize(w: number, h: number) { this.camera.aspect = w / Math.max(h, 1); this.camera.updateProjectionMatrix(); }
  snap(flight: FlightController) { this.desired.copy(flight.position).add(new THREE.Vector3(0, 3.8, 9.5)); this.camera.position.copy(this.desired); this.look.copy(flight.position).add(new THREE.Vector3(0, 1.3, -13)); this.camera.lookAt(this.look); }
  update(dt: number, flight: FlightController, menu: boolean) {
    if (menu) {
      this.menuTime += dt; this.desired.set(4 + Math.sin(this.menuTime * .08) * 1.3, 21 + Math.sin(this.menuTime * .12) * .3, 78); this.look.set(-3, 13, 5);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 2)); this.camera.lookAt(this.look); this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 55, 2, dt);
    } else {
      this.desired.copy(flight.position).add(new THREE.Vector3(0, 3.8, 9.5));
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * CAMERA_POSITION_RATE));
      const target = this.desired.copy(flight.position).add(new THREE.Vector3(0, 1.3, -13));
      this.look.lerp(target, 1 - Math.exp(-dt * CAMERA_LOOK_RATE)); this.camera.lookAt(this.look); this.camera.fov = THREE.MathUtils.damp(this.camera.fov, flight.turbo ? 63 : 55, CAMERA_FOV_RATE, dt);
    }
    this.camera.rotation.z = menu ? 0 : flight.roll * .12; this.camera.updateProjectionMatrix();
  }
}
