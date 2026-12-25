import * as THREE from 'three';
import type { FlightController } from './FlightController';
import { TUNING } from '../game/Tuning';

export const CAMERA_POSITION_RATE = TUNING.camera.positionRate;
export const CAMERA_LOOK_RATE = TUNING.camera.lookRate;
export const CAMERA_FOV_RATE = TUNING.camera.fovRate;
export type CameraMode = 'chase' | 'fpv';

export class DroneCamera {
  readonly camera = new THREE.PerspectiveCamera(55, 1, .1, 480);
  mode: CameraMode = 'chase';
  private look = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private targetLook = new THREE.Vector3();
  private menuTime = 0;
  private shakeTime = 0;

  constructor() {
    this.camera.position.set(4, 21, 78);
    this.look.set(-3, 13, 5);
    this.camera.lookAt(this.look);
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  }

  toggleMode(): CameraMode {
    this.mode = this.mode === 'chase' ? 'fpv' : 'chase';
    return this.mode;
  }

  snap(flight: FlightController) {
    if (this.mode === 'fpv') {
      this.desired.set(flight.position.x, flight.position.y + .15, flight.position.z - .75);
      this.look.set(flight.position.x, flight.position.y + .1, flight.position.z - 22);
    } else {
      this.desired.set(flight.position.x, flight.position.y + 3.6, flight.position.z + 9.2);
      this.look.set(flight.position.x, flight.position.y + 1.2, flight.position.z - 14);
    }
    this.camera.position.copy(this.desired);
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
      this.camera.rotation.z = 0;
    } else if (this.mode === 'fpv') {
      // First-person FPV cockpit camera with realistic prop-wash micro-vibration & horizon tilt!
      this.shakeTime += dt;
      const boost = Math.max(0, flight.boostLevel);
      const propWash = .012 + boost * .025 + Math.min(.02, Math.abs(flight.lateralVelocity) * .003);
      const sx = Math.sin(this.shakeTime * 47) * propWash;
      const sy = Math.cos(this.shakeTime * 59) * propWash * .8;
      this.desired.set(flight.position.x + sx, flight.position.y + .18 + sy, flight.position.z - .85);
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * 28));
      this.targetLook.set(
        flight.position.x + flight.lateralVelocity * .42,
        flight.position.y + .15 + flight.verticalVelocity * .32,
        flight.position.z - 24,
      );
      this.look.lerp(this.targetLook, 1 - Math.exp(-dt * 22));
      this.camera.lookAt(this.look);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 68 + Math.min(18, boost * 12), CAMERA_FOV_RATE, dt);
      this.camera.rotation.z = flight.roll * .38;
    } else {
      // Spring-arm Chase Camera: predictive horizontal + vertical look-ahead, outer-turn swing, damped horizon roll!
      this.shakeTime += dt;
      const boost = Math.max(0, flight.boostLevel);
      const turnLoad = Math.min(1, Math.abs(flight.lateralVelocity) / 6);
      const shakeAmp = boost > .25 ? (boost > 1.05 ? .065 : .026) * Math.min(1.4, boost) : turnLoad * .012;
      const shakeX = shakeAmp ? Math.sin(this.shakeTime * 41) * shakeAmp : 0;
      const shakeY = shakeAmp ? Math.cos(this.shakeTime * 53) * shakeAmp * .75 : 0;

      const pullback = Math.min(1.75, boost * 1.15);
      const bankSwing = -flight.lateralVelocity * .16; // swings slightly outside turn arc to showcase drone bank!
      this.desired.set(
        flight.position.x + bankSwing + shakeX,
        flight.position.y + 3.6 - Math.min(.35, boost * .22) + shakeY,
        flight.position.z + 9.2 + pullback,
      );
      this.camera.position.lerp(this.desired, 1 - Math.exp(-dt * CAMERA_POSITION_RATE));
      this.targetLook.set(
        flight.position.x + flight.lateralVelocity * .24,
        flight.position.y + 1.2 + flight.verticalVelocity * .22,
        flight.position.z - 15,
      );
      this.look.lerp(this.targetLook, 1 - Math.exp(-dt * CAMERA_LOOK_RATE));
      this.camera.lookAt(this.look);

      const targetFov = 55 + Math.min(18, boost * 12);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, CAMERA_FOV_RATE, dt);
      // Dampened horizon roll keeps the player comfortable while preserving bank sensation.
      this.camera.rotation.z = flight.roll * .12;
    }
    if (Math.abs(this.camera.fov - prevFov) > 1e-4) this.camera.updateProjectionMatrix();
  }
}
