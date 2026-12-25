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
  private targetLook = new THREE.Vector3();
  private menuTime = 0;

  constructor() {
    this.camera.position.set(4, 21, 78);
    this.look.set(-3, 13, 5);
    this.camera.lookAt(this.look);
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  }

  snap(flight: FlightController) {
    this.desired.set(flight.position.x, flight.position.y + 3.6, flight.position.z + 9.2);
    this.camera.position.copy(this.desired);
    this.look.set(flight.position.x, flight.position.y + 1.2, flight.position.z - 14);
    this.camera.lookAt(this.look);
  }

  update(dt: number, flight: FlightController, menu: boolean) {
    const prevFov = this.camera.fov;
    if (menu) {
      this.menuTime += dt;
      this.desired.set(4 + Math.sin(this.menuTime * .08) * 1.3, 21 + Math.sin(this.menuTime * .12) * .3, 78);
      this.look.set(-3, 13, 5);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 2));
      this.camera.lookAt(this.look);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 55, 2, dt);
    } else {
      const turboPull = flight.turbo ? 1.15 : 0;
      this.desired.set(flight.position.x, flight.position.y + 3.6 - (flight.turbo ? .25 : 0), flight.position.z + 9.2 + turboPull);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * CAMERA_POSITION_RATE));
      this.targetLook.set(flight.position.x + flight.lateralVelocity * .18, flight.position.y + 1.2, flight.position.z - 14);
      this.look.lerp(this.targetLook, 1 - Math.exp(-dt * CAMERA_LOOK_RATE));
      this.camera.lookAt(this.look);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, flight.turbo ? 66 : 55, CAMERA_FOV_RATE, dt);
    }
    this.camera.rotation.z = menu ? 0 : flight.roll * .14;
    if (Math.abs(this.camera.fov - prevFov) > 1e-4) this.camera.updateProjectionMatrix();
  }
}
