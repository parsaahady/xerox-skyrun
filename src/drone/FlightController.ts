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
  unlimitedBoost: boolean;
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
  unlimitedBoost: false,
};

export type Collision = 'ground' | 'boundary' | null;
export type FlightInput = Pick<ControlOutput, 'steering' | 'verticalInput' | 'turbo'>;

export const LATERAL_VELOCITY_TAU = TUNING.flight.lateralVelocityTau;
export const VERTICAL_VELOCITY_TAU = TUNING.flight.verticalVelocityTau;
export const ROLL_RESPONSE_RATE = TUNING.flight.rollRate;
export const PITCH_RESPONSE_RATE = TUNING.flight.pitchRate;
export const YAW_RESPONSE_RATE = TUNING.flight.yawRate;
export const RECOVERY_DURATION = .45;

export const BOOST_ACCEL_TAU = .22;
export const BOOST_GLIDE_TAU = .48;
export const BOOST_DRAIN_RATE = .22; // ~4.5s continuous boost from 100%, instantly refilled by rings & orbs
export const BOOST_REGEN_RATE = .18;
export const BOOST_REARM_THRESHOLD = .18;
export const OVERDRIVE_BONUS_SPEED = 2.4;
export const OVERDRIVE_DURATION = 1.1;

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
  peakSpeed = 0;
  lateralVelocity = 0;
  verticalVelocity = 0;
  altitude = DEFAULT_ALTITUDE;
  turbo = false;
  overdrive = false;
  boostEnergy = 1;
  boostDepleted = false;
  boostLevel = 0;
  collision: Collision = null;
  recovering = false;

  private overdriveLeft = 0;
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
    this.speed = this.settings.forwardSpeed;
    this.peakSpeed = 0;
    this.turbo = false;
    this.overdrive = false;
    this.boostEnergy = 1;
    this.boostDepleted = false;
    this.boostLevel = 0;
    this.overdriveLeft = 0;
    this.lastSafeDistance = 0;
    this.recoveryLeft = 0;
    this.recovering = false;
    this.collision = null;
    this.elapsed = 0;
  }

  /** Refills boost energy (e.g., on ring pass or energy orb) and optionally triggers Ring Afterburner overdrive! */
  addBoostEnergy(amount: number, triggerOverdrive = false) {
    this.boostEnergy = clamp(this.boostEnergy + amount, 0, 1);
    if (this.boostEnergy >= BOOST_REARM_THRESHOLD) this.boostDepleted = false;
    if (triggerOverdrive) {
      this.overdriveLeft = Math.max(this.overdriveLeft, OVERDRIVE_DURATION);
      this.overdrive = true;
      const surgeSpeed = this.settings.turboSpeed + OVERDRIVE_BONUS_SPEED;
      this.speed = Math.max(this.speed, surgeSpeed);
      this.peakSpeed = Math.max(this.peakSpeed, this.speed);
    }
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
    this.overdrive = false;
    this.overdriveLeft = 0;
    this.boostLevel = 0;
    this.speed = this.settings.forwardSpeed;
    this.roll = 0;
    this.pitch = 0;
    this.yaw = 0;
  }

  update(dt: number, input: number | FlightInput, active: boolean) {
    if (!active) {
      this.turbo = false;
      this.overdrive = false;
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
        this.speed = this.settings.forwardSpeed;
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
    const wasTurbo = this.turbo;
    const wantsBoost = controls.turbo;
    const canBoost = this.settings.unlimitedBoost || (!this.boostDepleted && this.boostEnergy > 0);
    this.turbo = wantsBoost && canBoost;

    if (this.overdriveLeft > 0) this.overdriveLeft = Math.max(0, this.overdriveLeft - dt);
    this.overdrive = this.overdriveLeft > 0;

    if (this.turbo) {
      if (!this.settings.unlimitedBoost) {
        this.boostEnergy = Math.max(0, this.boostEnergy - BOOST_DRAIN_RATE * dt);
        if (this.boostEnergy <= 0) {
          this.boostDepleted = true;
          this.turbo = false;
        }
      }
      // Visceral initial surge kick on fist close!
      if (!wasTurbo && this.turbo) {
        const kick = this.settings.forwardSpeed + (this.settings.turboSpeed - this.settings.forwardSpeed) * .45;
        this.speed = Math.max(this.speed, kick);
      }
    } else {
      this.boostEnergy = Math.min(1, this.boostEnergy + BOOST_REGEN_RATE * dt);
      if (this.boostDepleted && this.boostEnergy >= BOOST_REARM_THRESHOLD) this.boostDepleted = false;
    }

    const baseSpeed = this.settings.forwardSpeed;
    // Realistic dive/climb aerodynamics: diving builds forward momentum; steep climbing adds light gravity drag.
    const aeroDelta = this.verticalVelocity < -.15
      ? Math.min(2.0, -this.verticalVelocity * .55)
      : this.verticalVelocity > .15
        ? -Math.min(.9, this.verticalVelocity * .22)
        : 0;
    const boostTarget = (this.overdrive
      ? this.settings.turboSpeed + OVERDRIVE_BONUS_SPEED
      : this.turbo
        ? this.settings.turboSpeed
        : baseSpeed) + aeroDelta;
    const speedTau = boostTarget > this.speed ? BOOST_ACCEL_TAU : BOOST_GLIDE_TAU;
    if (this.speed <= 0) this.speed = baseSpeed;
    this.speed += (boostTarget - this.speed) * (1 - Math.exp(-dt / speedTau));
    if (Math.abs(this.speed - baseSpeed) < .02 && boostTarget === baseSpeed) this.speed = baseSpeed;

    const span = Math.max(1, this.settings.turboSpeed - baseSpeed);
    this.boostLevel = clamp((this.speed - baseSpeed) / span, 0, 1.5);
    this.peakSpeed = Math.max(this.peakSpeed, this.speed);

    this.distance = Math.min(this.course.length, this.distance + this.speed * dt);

    const steering = clamp(controls.steering, -1, 1);
    const vertical = clamp(controls.verticalInput, -1, 1);
    // High-speed banking gives slightly crisper turn authority, with subtle alpine hover micro-bob.
    const speedBankScale = 1 + Math.min(.2, this.boostLevel * .15);
    const target = steering * this.settings.maxLateralSpeed;
    this.lateralVelocity += (target - this.lateralVelocity) * (1 - Math.exp(-dt / LATERAL_VELOCITY_TAU));
    this.position.x += this.lateralVelocity * dt;

    const verticalTarget = vertical * (vertical > 0 ? this.settings.climbSpeed : this.settings.descentSpeed);
    this.verticalVelocity += (verticalTarget - this.verticalVelocity) * (1 - Math.exp(-dt / VERTICAL_VELOCITY_TAU));
    if ((this.altitude >= this.settings.maxAltitude && verticalTarget > 0) || (this.altitude <= this.settings.minAltitude && verticalTarget < 0)) {
      this.verticalVelocity = 0;
    }
    this.altitude = clamp(this.altitude + this.verticalVelocity * dt, this.settings.minAltitude, this.settings.maxAltitude);

    const hoverBob = Math.sin(this.elapsed * 3.8) * .035 * (1 - Math.min(.7, Math.abs(vertical)));
    this.course.sample(this.distance, this.center, this.tangent);
    this.position.z = this.center.z;
    this.position.y = altitudeReference(this.position.z) + this.altitude + hoverBob;
    this.velocity.set(this.lateralVelocity, this.verticalVelocity, -this.speed);

    // Expressive realistic quadcopter banking roll (~27 deg max) + forward thrust pitch + turn yaw coupling.
    const propWashRoll = Math.abs(this.lateralVelocity) > 3.5 ? Math.sin(this.elapsed * 29) * .012 : 0;
    this.roll += (-steering * .46 * speedBankScale + propWashRoll - this.roll) * (1 - Math.exp(-dt * ROLL_RESPONSE_RATE));
    const targetPitch = -.06 - this.boostLevel * .11 - vertical * .085;
    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-dt * PITCH_RESPONSE_RATE));
    this.yaw += (-steering * .16 - this.yaw) * (1 - Math.exp(-dt * YAW_RESPONSE_RATE));

    this.collision = this.collisionAt();
    if (this.collision) this.recover();
  }

  get recoveryProgress() { return this.recovering ? clamp(1 - this.recoveryLeft / RECOVERY_DURATION, 0, 1) : 0; }
  get activeTime() { return this.elapsed; }
}
