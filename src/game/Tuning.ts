/** Single source of truth for input, flight and camera responsiveness tuning. */
export const TUNING = {
  input: {
    steering: {
      deadZone: .038,
      maxSteering: .24,
      tiltWeight: .68,
      verticalDeadZone: .035,
      maxVertical: .20,
      smoothing: .055,
      verticalSmoothing: .065,
      graceMs: 450,
      neutralAfterMs: 900,
      calibrationMs: 500,
      calibrationMoveTolerance: .085,
      calibrationDecayRate: 1.4,
      directionTestMs: 180,
      directionThreshold: .18,
    },
    hand: {
      deadZone: .04,
      maxMovement: .72,
      smoothing: .07,
      confidence: .45,
      fistOnMs: 80,
      fistOffMs: 110,
      blinkGraceMs: 140,
      gestureConfidence: .55,
      neutralMs: 450,
      calibrationMoveTolerance: .08,
      calibrationDecayRate: 1.4,
    },
    /** One Euro adaptive smoothing: high beta boosts cutoff on fast movement while base tau suppresses rest jitter. */
    oneEuro: { bodyBeta: 1.25, verticalBeta: 1.1, handBeta: 1.0, derivativeCutoffHz: 1.5, renderFollowTau: .018 },
  },
  flight: { lateralVelocityTau: .045, verticalVelocityTau: .05, rollRate: 15, pitchRate: 12, yawRate: 12 },
  camera: { positionRate: 16, lookRate: 18, fovRate: 8 },
  playerLock: {
    maxPoses: 1,
    minScaleRatio: .5,
    maxScaleRatio: 2.0,
    positionTolerance: 1.8,
    minPositionTolerance: .18,
    lostReleaseMs: 3200,
    stableMs: 700,
    profileAlpha: .18,
  },
};

export const HAND_TARGET_FPS_LITE = 8;
export const DEFAULT_TRACKING_FPS = 24;
export const clampPoseFps = (fps: number) => Math.max(12, Math.min(30, fps));
/** Hand runs in its own parallel worker: up to 24 FPS normally, 8 FPS in lite mode. */
export const handTargetFps = (lite: boolean, poseFps: number) => lite ? HAND_TARGET_FPS_LITE : Math.min(24, clampPoseFps(poseFps));
