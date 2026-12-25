import * as THREE from 'three';
import { clamp } from '../game/math';
import { heightAt, waterY } from '../environment/Terrain';
import { RaceCourse, DEFAULT_ALTITUDE, MIN_ALTITUDE, MAX_ALTITUDE, CLIMB_SPEED, DESCENT_SPEED, FORWARD_SPEED, TURBO_SPEED, MAX_LATERAL, MAX_LATERAL_SPEED, altitudeReference } from '../gameplay/RaceCourse';
import { TUNING } from '../game/Tuning';
import type { ControlOutput } from '../hand/TrackingTypes';

export interface FlightSettings {
  forwardSpeed: number;
  turboSpeed: number;
  maxLateralSpeed: number;
  boundary: number;
  minAltitude: number;
  defaultAltitude: number;
  maxAltitude: number;
  climbSpeed: number;
  descentSpeed: number;
}

export const defaultFlightSettings: FlightSettings = {
  forwardSpeed: FORWARD_SPEED,
  turboSpeed: TURBO_SPEED,
  maxLateralSpeed: MAX_LATERAL_SPEED,
  boundary: MAX_LATERAL,
  minAltitude: MIN_ALTITUDE,
  defaultAltitude: DEFAULT_ALTITUDE,
  maxAltitude: MAX_ALTITUDE,
  climbSpeed: CLIMB_SPEED,
  descentSpeed: DESCENT_SPEED,
};

export type Collision = 'ground' | 'boundary' | null;
export type FlightInput = Pick<ControlOutput, 'steering' | 'verticalInput' | 'turbo'>;

export const LATERAL_VELOCITY_TAU = TUNING.flight.lateralVelocityTau;
export const VERTICAL_VELOCITY_TAU = TUNING.flight.verticalVelocityTau;
export const ROLL_RESPONSE_RATE = TUNING.flight.rollRate;
export const PITCH_RESPONSE_RATE = TUNING.flight.pitchRate;
export const YAW_RESPONSE_RATE = TUNING.flight.yawRate;
export const RECOVERY_DURATION = .45;

export class FlightController {
  readonly position = new THREE.Vector3();
  readonly previous = new THREE.Vector3();
  readonly startPosition = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly course = new RaceCourse();
  readonly settings = { ...defaultFlightSettings };
  readonly forward = new THREE.Vector3(0, 0, -1);
  readonly center = new THREE.Vector3();
  readonly tangent = new THREE.Vector3();
  readonly safePosition = new THREE.Vector3();

  distance = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  lateralVelocity = 0;
  verticalVelocity = 0;
  altitude = DEFAULT_ALTITUDE;
  turbo = false;
  collision: Collision = null;
  recovering = false;

  private recoveryLeft = 0;
  private lastSafeDistance = 0;
  private elapsed = 0;

  constructor() {
    this.course.sample(0, this.startPosition);
    this.reset();
  }

  reset() {
    this.distance = 0;
    this.course.sample(0, this.position);
    this.previous.copy(this.position);
    this.startPosition.copy(this.position);
    this.safePosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.lateralVelocity = 0;
    this.verticalVelocity = 0;
    this.altitude = this.settings.defaultAltitude;
    this.position.y = altitudeReference(this.position.z) + this.altitude;
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.turbo = false;
    this.lastSafeDistance = 0;
    this.recoveryLeft = 0;
    this.recovering = false;
    this.collision = null;
    this.elapsed = 0;
  }

  checkpoint(index: number) {
    const d = this.course.safeAfterRing(index);
    if (d <= this.lastSafeDistance) return;
    this.lastSafeDistance = d;
    this.course.sample(d, this.safePosition);
    this.safePosition.y = altitudeReference(this.safePosition.z) + this.altitude;
  }

  collisionAt(position = this.position): Collision {
    const ground = Math.max(heightAt(position.x, position.z), waterY(position.z));
    if (position.y < ground + .9) return 'ground';
    this.course.sample(this.course.startZ - position.z, this.center);
    if (Math.abs(position.x - this.center.x) > this.settings.boundary) return 'boundary';
    return null;
  }

  recover() {
    this.recovering = true;
    this.recoveryLeft = RECOVERY_DURATION;
    this.velocity.set(0, 0, 0);
    this.lateralVelocity = 0;
    this.verticalVelocity = 0;
    this.turbo = false;
    this.roll = 0;
    this.pitch = 0;
    this.yaw = 0;
  }

  update(dt: number, input: number | FlightInput, active: boolean) {
    if (!active) {
      this.turbo = false;
      this.verticalVelocity = 0;
      return;
    }
    this.elapsed += dt;
    if (this.recovering) {
      this.recoveryLeft -= dt;
      if (this.recoveryLeft <= 0) {
        this.position.copy(this.safePosition);
        this.altitude = clamp(this.safePosition.y - altitudeReference(this.position.z), this.settings.minAltitude, this.settings.maxAltitude);
        this.position.y = Math.max(
          altitudeReference(this.position.z) + this.altitude,
          Math.max(heightAt(this.position.x, this.position.z), waterY(this.position.z)) + 3,
        );
        this.previous.copy(this.position);
        this.distance = this.lastSafeDistance;
        this.recovering = false;
        this.collision = null;
      }
      return;
    }

    this.previous.copy(this.position);
    if (this.collisionAt() === 'ground') {
      this.collision = 'ground';
      this.recover();
      return;
    }

    const controls = typeof input === 'number' ? { steering: input, verticalInput: 0, turbo: false } : input;
    this.turbo = controls.turbo;
    const forward = controls.turbo ? this.settings.turboSpeed : this.settings.forwardSpeed;
    this.distance = Math.min(this.course.length, this.distance + forward * dt);

    const steering = clamp(controls.steering, -1, 1);
    const vertical = clamp(controls.verticalInput, -1, 1);
    const target = steering * this.settings.maxLateralSpeed;
    this.lateralVelocity += (target - this.lateralVelocity) * (1 - Math.exp(-dt / LATERAL_VELOCITY_TAU));
    this.position.x += this.lateralVelocity * dt;

    const verticalTarget = vertical * (vertical > 0 ? this.settings.climbSpeed : this.settings.descentSpeed);
    this.verticalVelocity += (verticalTarget - this.verticalVelocity) * (1 - Math.exp(-dt / VERTICAL_VELOCITY_TAU));
    if ((this.altitude >= this.settings.maxAltitude && verticalTarget > 0) || (this.altitude <= this.settings.minAltitude && verticalTarget < 0)) {
      this.verticalVelocity = 0;
    }
    this.altitude = clamp(this.altitude + this.verticalVelocity * dt, this.settings.minAltitude, this.settings.maxAltitude);

    this.course.sample(this.distance, this.center, this.tangent);
    this.position.z = this.center.z;
    this.position.y = altitudeReference(this.position.z) + this.altitude;
    this.velocity.set(this.lateralVelocity, this.verticalVelocity, -forward);
    this.speed = forward;

    this.roll += (-steering * .36 - this.roll) * (1 - Math.exp(-dt * ROLL_RESPONSE_RATE));
    const targetPitch = -.045 - (controls.turbo ? .075 : 0) - vertical * .065;
    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-dt * PITCH_RESPONSE_RATE));
    this.yaw += (-steering * .12 - this.yaw) * (1 - Math.exp(-dt * YAW_RESPONSE_RATE));

    this.collision = this.collisionAt();
    if (this.collision) this.recover();
  }

  get recoveryProgress() { return this.recovering ? clamp(1 - this.recoveryLeft / RECOVERY_DURATION, 0, 1) : 0; }
  get activeTime() { return this.elapsed; }
}
