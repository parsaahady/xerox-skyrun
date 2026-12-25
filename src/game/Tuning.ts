/** Single source of truth for input, flight and camera responsiveness tuning. */
export const TUNING = {
  input: {
    steering: {
      deadZone: .07, maxSteering: .35, smoothing: .14, graceMs: 500, neutralAfterMs: 1000,
      calibrationMs: 700, directionTestMs: 250, directionThreshold: .18,
    },
    hand: {
      deadZone: .05, maxMovement: .8, smoothing: .14, confidence: .5, fistOnMs: 200, fistOffMs: 120,
      gestureConfidence: .6, neutralMs: 700,
    },
    /** One Euro adaptive smoothing: beta boosts cutoff on fast movement while base tau suppresses rest jitter. */
    oneEuro: { bodyBeta: .45, handBeta: .45, derivativeCutoffHz: 1 },
  },
  flight: { lateralVelocityTau: .07, verticalVelocityTau: .07, rollRate: 12, pitchRate: 10 },
  camera: { positionRate: 14, lookRate: 16, fovRate: 6 },
  playerLock: {
    maxPoses: 3,
    minScaleRatio: .65,
    maxScaleRatio: 1.55,
    positionTolerance: 1.2,
    minPositionTolerance: .1,
    lostReleaseMs: 2200,
    stableMs: 800,
    profileAlpha: .08,
  },
};

export const HAND_TARGET_FPS_LITE = 5;
export const clampPoseFps = (fps: number) => Math.max(12, Math.min(15, fps));
/** Hand altitude/turbo inference is throttled only in lite mode; normal mode keeps the pose rate. */
export const handTargetFps = (lite: boolean, poseFps: number) => lite ? HAND_TARGET_FPS_LITE : clampPoseFps(poseFps);
