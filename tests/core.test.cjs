const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const base = '../node_modules/.cache/skyrun-tests/';
const { bodyCenter, normalizedSteering, normalizedBodyAltitude, SteeringController } = require(base + 'hand/Steering.js');
const { PlayerLock } = require(base + 'hand/PlayerLock.js');
const { palmCenter, normalizedAltitude, HandController, HAND_CONFIG } = require(base + 'hand/HandControl.js');
const { classifyHandGesture, gesture } = require(base + 'hand/GestureDetector.js');
const { RaceCourse, RING_COUNT, RING_RADIUS, ACCEPT_RADIUS, RING_ALTITUDES, RING_SPECS, FLIGHT_HEIGHT, DEFAULT_ALTITUDE, MIN_ALTITUDE, MAX_ALTITUDE, FORWARD_SPEED, TURBO_SPEED, MAX_LATERAL_SPEED, CLIMB_SPEED, DESCENT_SPEED, altitudeReference } = require(base + 'gameplay/RaceCourse.js');
const { ringCrossing, ringCrossingDetail } = require(base + 'gameplay/RingGate.js');
const { calculateScore, formatRaceTime, RaceTimer, ScoreTracker, gradeRingOffset, comboMultiplier } = require(base + 'gameplay/RaceState.js');
const { FlightController, RECOVERY_DURATION, OVERDRIVE_BONUS_SPEED } = require(base + 'drone/FlightController.js');
const { DroneCamera, CAMERA_POSITION_RATE, CAMERA_LOOK_RATE } = require(base + 'drone/DroneCamera.js');
const { heightAt, waterY } = require(base + 'environment/Terrain.js');
const { parseLaunchOptions } = require(base + 'game/LaunchOptions.js');
const { chooseDelegate, isSoftwareRenderer, isSlowIntegratedGpu, failureNote } = require(base + 'hand/Delegate.js');
const { OneEuroFilter, oneEuroT90, firstOrderT90 } = require(base + 'game/Smoothing.js');
const { TUNING, handTargetFps, clampPoseFps } = require(base + 'game/Tuning.js');
const { modelDue, carryPhase } = require(base + 'hand/TrackingSchedule.js');

function pose(x = .5, width = .2, shoulderY = .3, tilt = 0) {
  const p = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 1 }));
  p[0] = { x, y: shoulderY - .12, visibility: 1 };
  const dy = tilt * width * .5;
  p[11] = { x: x - width / 2, y: shoulderY - dy, visibility: 1 };
  p[12] = { x: x + width / 2, y: shoulderY + dy, visibility: 1 };
  p[23] = { x: x - width / 2, y: shoulderY + .4, visibility: 1 };
  p[24] = { x: x + width / 2, y: shoulderY + .4, visibility: 1 };
  return p;
}

function hand(y = .5, label = 'Right', gestureLabel = 'Open_Palm', confidence = .9, gestureConfidence = .9) {
  const p = Array.from({ length: 21 }, (_, i) => ({ x: .5 + (i % 5) * .025, y: y + (i % 4) * .015, visibility: 0 }));
  p[0] = { x: .5, y: y + .08, visibility: 0 };
  p[5] = { x: .43, y: y - .04, visibility: 0 };
  p[9] = { x: .5, y: y - .08, visibility: 0 };
  p[13] = { x: .57, y: y - .04, visibility: 0 };
  p[17] = { x: .62, y: y, visibility: 0 };
  return { landmarks: p, handedness: label, confidence, gesture: gestureLabel, gestureConfidence };
}

function handLandmarks(closed = false) {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  pts[0] = { x: 0, y: 0, z: 0 }; // wrist
  pts[1] = { x: -.03, y: -.02, z: 0 };
  pts[2] = { x: -.05, y: -.05, z: 0 };
  pts[3] = { x: closed ? -.02 : -.07, y: closed ? -.06 : -.08, z: 0 };
  pts[4] = { x: closed ? .02 : -.09, y: closed ? -.07 : -.11, z: 0 };
  const xs = [-.035, -.01, .015, .04];
  const bases = [5, 9, 13, 17];
  for (let i = 0; i < 4; i++) {
    const b = bases[i], x = xs[i];
    pts[b] = { x, y: -.09, z: 0 };
    pts[b + 1] = { x, y: closed ? -.12 : -.14, z: closed ? -.02 : 0 };
    pts[b + 2] = { x, y: closed ? -.09 : -.18, z: closed ? -.03 : 0 };
    pts[b + 3] = { x, y: closed ? -.06 : -.22, z: closed ? -.01 : 0 };
  }
  return pts;
}

function canvas() {
  const grad = { addColorStop() {} };
  return {
    width: 0, height: 0,
    getContext: () => ({
      fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', shadowColor: '', shadowBlur: 0,
      fillText() {}, fillRect() {}, clearRect() {}, strokeRect() {}, beginPath() {}, arc() {}, stroke() {}, fill() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {},
      createLinearGradient: () => grad, createRadialGradient: () => grad,
    }),
  };
}
global.document = { createElement: () => canvas() };
const { Checkpoints } = require(base + 'gameplay/Checkpoints.js');

function gate(id = 1) { return { id, order: id, distance: 0, position: new THREE.Vector3(0, 6, 0), normal: new THREE.Vector3(0, 0, 1), radius: ACCEPT_RADIUS, collected: false }; }
function cross(checkpoints, g, x = g.position.x, y = g.position.y) {
  checkpoints.setPrevious(new THREE.Vector3(x, y, g.position.z + 1));
  return checkpoints.update(.016, new THREE.Vector3(x, y, g.position.z - 1), true);
}
function calibrated() {
  const s = new SteeringController();
  s.beginCalibration();
  s.calibrateNow(pose(), [hand()]);
  return s;
}

test('launch options parse lite mode and delegate override flags', () => {
  assert.equal(parseLaunchOptions('').lite, false);
  assert.equal(parseLaunchOptions('?lite=0').lite, false);
  assert.equal(parseLaunchOptions('?lite=1').lite, true);
  assert.equal(parseLaunchOptions('?lite=true').lite, true);
  assert.equal(parseLaunchOptions('').delegate, 'auto');
  assert.equal(parseLaunchOptions('?delegate=cpu').delegate, 'CPU');
  assert.equal(parseLaunchOptions('?delegate=GPU').delegate, 'GPU');
  assert.equal(parseLaunchOptions('?delegate=bogus').delegate, 'auto');
});

test('capture and inference resolutions are configurable with fast native 4:3 defaults', () => {
  assert.deepEqual(parseLaunchOptions('').capture, { width: 640, height: 480 });
  assert.deepEqual(parseLaunchOptions('').infer, { width: 320, height: 240 });
  assert.equal(parseLaunchOptions('').maxPoses, 1);
  assert.equal(parseLaunchOptions('?poses=2').maxPoses, 2);
  const lite = parseLaunchOptions('?lite=1');
  assert.deepEqual(lite.capture, { width: 640, height: 480 });
  assert.deepEqual(lite.infer, { width: 320, height: 240 });
  const custom = parseLaunchOptions('?capture=1280x720&infer=480x360');
  assert.deepEqual(custom.capture, { width: 1280, height: 720 });
  assert.deepEqual(custom.infer, { width: 480, height: 360 });
  const invalid = parseLaunchOptions('?capture=9999x9999&infer=10x10&poses=9');
  assert.deepEqual(invalid.capture, { width: 640, height: 480 });
  assert.deepEqual(invalid.infer, { width: 320, height: 240 });
  assert.equal(invalid.maxPoses, 1);
});

test('delegate selection uses GPU on discrete GPUs and XNNPACK CPU on software GL or Intel UHD iGPUs', () => {
  const discrete = { available: true, vendor: 'NVIDIA', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3050)', software: false };
  const irisXe = { available: true, vendor: 'Intel', renderer: 'Mesa Intel Iris Xe Graphics', software: false };
  const intelUhd = { available: true, vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630)', software: false };
  const software = { available: true, vendor: 'Google', renderer: 'ANGLE SwiftShader', software: true };
  assert.equal(chooseDelegate('CPU', discrete).requested, 'CPU');
  assert.equal(chooseDelegate('GPU', intelUhd).requested, 'GPU');
  assert.equal(chooseDelegate('auto', discrete).requested, 'GPU');
  assert.equal(chooseDelegate('auto', irisXe).requested, 'GPU');
  assert.equal(chooseDelegate('auto', intelUhd).requested, 'CPU');
  assert.match(chooseDelegate('auto', intelUhd).note, /iGPU offload/);
  assert.equal(chooseDelegate('auto', software).requested, 'CPU');
  assert.match(chooseDelegate('auto', software).note, /software GL/);
  assert.equal(isSlowIntegratedGpu(intelUhd.vendor, intelUhd.renderer), true);
  assert.equal(isSlowIntegratedGpu(discrete.vendor, discrete.renderer), false);
  assert.equal(isSoftwareRenderer('Mesa', 'llvmpipe (LLVM 15)'), true);
  assert.equal(isSoftwareRenderer('Intel', 'Mesa Intel UHD Graphics'), false);
  const note = failureNote('GPU failed', new Error('x'.repeat(200)));
  assert.match(note, /^GPU failed: x+/);
  assert.ok(note.length <= 140);
});

test('One Euro smoothing is ultra-snappy on steps and suppresses rest jitter', () => {
  const params = { tau: TUNING.input.steering.smoothing, beta: TUNING.input.oneEuro.bodyBeta, derivativeCutoffHz: TUNING.input.oneEuro.derivativeCutoffHz };
  const t90 = oneEuroT90(params);
  assert.ok(t90 > .01 && t90 < .10, `expected snappy t90 < 100ms, got ${t90 * 1000}ms`);
  assert.ok(t90 < firstOrderT90(params.tau));
  const filter = new OneEuroFilter(params);
  filter.reset(0);
  let peak = 0;
  for (let i = 0; i < 600; i++) {
    const target = (Math.floor(i / 4) % 2 ? -1 : 1) * .04;
    const out = filter.filter(target, 1 / 60);
    if (i > 120) peak = Math.max(peak, Math.abs(out));
  }
  assert.ok(peak < .032, `expected jitter attenuation, got peak ${peak}`);
  const s = calibrated();
  let reached = null;
  for (let i = 0; i < 60; i++) {
    const out = s.update(pose(.62), [hand()], 1000 + i * 1000 / 60, 1 / 60);
    if (reached === null && out.steering >= .9) reached = i * 1000 / 60;
  }
  assert.ok(reached !== null && reached < 100, `expected <100ms response, got ${reached}ms`);
});

test('One Euro fresh-sample version mode stays crisp at 60Hz over 20Hz camera updates', () => {
  const s = calibrated();
  let version = 1;
  let reached = null;
  for (let i = 0; i < 30; i++) {
    const now = 1000 + i * (1000 / 60);
    if (i % 3 === 0) version++; // 20 Hz camera frames
    const out = s.update(pose(.62), [hand()], now, 1 / 60, version, version);
    if (reached === null && out.steering >= .9) reached = i * (1000 / 60);
  }
  assert.ok(reached !== null && reached < 150, `expected <150ms response with 20Hz samples, got ${reached}ms`);
});

test('rAF-driven model scheduling supports up to 30 FPS pose and parallel hand rates', () => {
  assert.equal(clampPoseFps(30), 30);
  assert.equal(clampPoseFps(24), 24);
  assert.equal(clampPoseFps(8), 12);
  assert.equal(handTargetFps(true, 24), 8);
  assert.equal(handTargetFps(false, 24), 24);
  assert.equal(handTargetFps(false, 30), 24);
  const interval = 1000 / 24;
  let last = 0, sends = 0, busyUntil = -1, first = -1, latest = -1;
  const frame = 1000 / 60;
  for (let now = 0; now < 2000; now += frame) {
    if (modelDue(last, now, interval, now < busyUntil)) {
      last = carryPhase(last, now, interval);
      sends++;
      busyUntil = now + 20;
      if (first < 0) first = now;
      latest = now;
    }
  }
  const fps = (sends - 1) * 1000 / (latest - first);
  assert.ok(fps > 22.5 && fps < 25.0, `expected ~24 FPS, got ${fps}`);
});

test('3D/2D landmark fist classifier detects Closed_Fist and Open_Palm reliably', () => {
  const fistPts = handLandmarks(true);
  const openPts = handLandmarks(false);
  const f = classifyHandGesture(fistPts, fistPts);
  const o = classifyHandGesture(openPts, openPts);
  assert.equal(f.gesture, 'Closed_Fist');
  assert.ok(f.confidence >= HAND_CONFIG.gestureConfidence);
  assert.equal(o.gesture, 'Open_Palm');
  assert.ok(o.confidence >= .65);
  assert.equal(gesture(fistPts), 'fist');
  assert.equal(gesture(openPts), 'open');
});

test('player lock keeps foreground player, allows leaning, and rejects smaller people behind', () => {
  const lock = new PlayerLock();
  const main = pose(.5, .22), leaning = pose(.7, .14), behind = pose(.54, .09);
  let result = lock.update([main, behind], 1000, 1);
  assert.equal(result.state, 'locked');
  assert.equal(result.pose, main);
  // Leaning/turning narrows shoulder width slightly and moves laterally; must stay locked!
  result = lock.update([leaning, behind], 1050, 2);
  assert.equal(result.state, 'locked');
  assert.equal(result.pose, leaning);
  // Main leaves, smaller person behind is rejected during grace window
  result = lock.update([behind], 1200, 3);
  assert.equal(result.state, 'lost');
  assert.equal(result.pose, null);
  result = lock.update([main, behind], 2600, 4);
  assert.equal(result.pose, main);
  // Main gone past lostReleaseMs (3200ms) + stableMs (700ms) -> clean takeover
  result = lock.update([behind], 3000, 5);
  assert.equal(result.pose, null);
  result = lock.update([behind], 6300, 6);
  assert.equal(result.pose, null);
  result = lock.update([behind], 7100, 7);
  assert.equal(result.state, 'locked');
  assert.equal(result.pose, behind);
  assert.equal(result.takeover, true);
  assert.equal(lock.takeovers, 1);
});

test('body center computes shoulder-dominant x, nose+shoulder y, width and lean tilt', () => {
  const p = pose(.55, .24, .32, .2);
  const c = bodyCenter(p);
  assert.ok(Math.abs(c.x - .55) < 1e-6);
  assert.equal(c.shoulderWidth, .24);
  assert.ok(Math.abs(c.tilt - .2) < 1e-6);
  p[23].visibility = 0; p[24].visibility = 0;
  assert.ok(Math.abs(bodyCenter(p).x - .55) < 1e-6);
  p[11].visibility = 0;
  assert.equal(bodyCenter(p), null);
});

test('shoulder shift AND shoulder lean tilt steer cleanly with 3.8% dead zone and inversion', () => {
  assert.equal(normalizedSteering(.505, .5, .2), 0);
  assert.ok(normalizedSteering(.53, .5, .2) > 0);
  assert.ok(normalizedSteering(.47, .5, .2) < 0);
  assert.equal(normalizedSteering(.55, .5, .2), 1);
  assert.equal(normalizedSteering(.45, .5, .2), -1);
  // Leaning shoulders right (positive tiltDelta) steers right even with x centered!
  assert.ok(normalizedSteering(.5, .5, .2, 'medium', false, .22) > .4);
  assert.ok(normalizedSteering(.5, .5, .2, 'medium', false, -.22) < -.4);
  assert.ok(normalizedSteering(.53, .5, .2, 'low') < normalizedSteering(.53, .5, .2, 'medium'));
  assert.ok(normalizedSteering(.53, .5, .2, 'high') > normalizedSteering(.53, .5, .2, 'medium'));
  assert.ok(normalizedSteering(.53, .5, .2, 'medium', true) < 0);
});

test('slight body rise/dip controls altitude smoothly without lean false-dive', () => {
  assert.equal(normalizedBodyAltitude(.30, .30, .2), 0);
  assert.ok(normalizedBodyAltitude(.27, .30, .2) > .5, 'rising slightly climbs');
  assert.ok(normalizedBodyAltitude(.33, .30, .2) < -.5, 'dipping slightly descends');
  assert.equal(normalizedBodyAltitude(.24, .30, .2), 1);
  assert.equal(normalizedBodyAltitude(.36, .30, .2), -1);

  const s = calibrated();
  // Rise body slightly -> positive verticalInput!
  const climb = s.update(pose(.5, .2, .26), [], 1000, .2);
  assert.ok(climb.verticalInput > .4);
  // Dip body slightly -> negative verticalInput!
  const dive = s.update(pose(.5, .2, .34), [], 1200, .2);
  assert.ok(dive.verticalInput < -.4);
  // Lean sideways slightly -> steers right without accidentally diving
  const lean = s.update(pose(.5, .2, .305, .22), [], 1400, .2);
  assert.ok(lean.steering > .3);
  assert.ok(Math.abs(lean.verticalInput) < .15);
});

test('body tracking grace preserves steering then neutralizes cleanly', () => {
  const s = calibrated();
  s.update(pose(.62), [hand()], 1000, .5);
  assert.ok(s.value > .8);
  const held = s.value;
  s.update([], [hand()], 1200, .1);
  assert.equal(s.value, held);
  s.update([], [hand()], 1600, .1);
  assert.ok(s.value < held);
  s.update([], [hand()], 2000, .1);
  assert.equal(s.value, 0);
  assert.equal(s.bodyValid, false);
  assert.equal(s.hand.valid, true);
});

test('hand palm uses wrist and knuckles, with confidence and stable scale', () => {
  const h = hand();
  const p = palmCenter(h.landmarks);
  assert.ok(p.x > .45 && p.x < .6);
  assert.ok(p.scale > .1);
  assert.equal(p.confidence, 1);
  h.landmarks[0] = { x: .5, y: .5, presence: .1 };
  assert.equal(palmCenter(h.landmarks), null);
});

test('hand controls speed boost ONLY — either fist activates turbo, altitude stays body-only', () => {
  const h = new HandController();
  h.beginCalibration();
  // Left hand fist activates turbo without locking out Right hand in auto mode
  h.update([hand(.5, 'Left', 'Closed_Fist')], 1000, .05);
  h.update([hand(.5, 'Left', 'Closed_Fist')], 1090, .05);
  assert.equal(h.turbo, true);
  assert.equal(h.value, 0, 'hand never emits altitude');
  // Open palm turns turbo off after off-hysteresis
  h.update([hand(.5, 'Left', 'Open_Palm')], 1130, .05);
  assert.equal(h.turbo, true);
  h.update([hand(.5, 'Left', 'Open_Palm')], 1250, .05);
  assert.equal(h.turbo, false);
  // Right hand fist also activates turbo cleanly!
  h.update([hand(.5, 'Right', 'Closed_Fist')], 1300, .05);
  h.update([hand(.5, 'Right', 'Closed_Fist')], 1390, .05);
  assert.equal(h.turbo, true);
  // Low confidence fist ignored
  h.update([hand(.5, 'Right', 'Closed_Fist', .9, .2)], 1600, .05);
  h.update([hand(.5, 'Right', 'Closed_Fist', .9, .2)], 1800, .05);
  assert.equal(h.turbo, false);
  // Immediate loss turns off turbo
  h.update([hand(.5, 'Right', 'Closed_Fist')], 1900, .05);
  h.update([hand(.5, 'Right', 'Closed_Fist')], 1990, .05);
  assert.equal(h.turbo, true);
  h.update([], 2000, .05);
  assert.equal(h.turbo, false);
  assert.equal(HAND_CONFIG.fistOnMs, 80);
});

test('fast 0.5s body-only calibration locks neutral center, tilt & height with NO hand needed', () => {
  const s = new SteeringController();
  s.beginCalibration();
  for (let t = 0; t <= 300; t += 50) s.update(pose(.5 + (t % 100 ? .012 : -.012), .2, .32), [], t, .05);
  const progressBeforeBlink = s.progress;
  assert.ok(progressBeforeBlink > .4);
  s.update([], [], 350, .05);
  assert.ok(s.progress >= progressBeforeBlink * .9);
  for (let t = 400; t <= 700; t += 50) s.update(pose(.5, .2, .32), [], t, .05);
  assert.equal(s.stage, 'done');
  assert.equal(s.calibrating, false);
  assert.ok(Math.abs(s.neutral.x - .5) < .02);
  assert.ok(Number.isFinite(s.neutral.y));
});

test('bystander hand outside locked player personal zone is ignored and cannot trigger turbo', () => {
  const s = new SteeringController();
  s.beginCalibration();
  assert.equal(s.calibrateNow(pose(.82, .18), []), true);
  const bystanderFist = hand(.45, 'Right', 'Closed_Fist');
  for (const pt of bystanderFist.landmarks) pt.x -= .35; // near x = .15
  s.update(pose(.82, .18), [bystanderFist], 1000, .05);
  const out = s.update(pose(.82, .18), [bystanderFist], 1150, .05);
  assert.equal(out.turbo, false);
  assert.equal(s.hand.valid, false);
});

test('shared output combines body steering, body altitude and fist turbo simultaneously', () => {
  const s = calibrated();
  s.update(pose(.56, .2, .25, .15), [hand(.45, 'Right', 'Closed_Fist')], 1000, .05);
  const first = s.update(pose(.56, .2, .25, .15), [hand(.45, 'Right', 'Closed_Fist')], 1100, .1);
  assert.ok(first.steering > .5);
  assert.ok(first.verticalInput > .5);
  assert.equal(first.turbo, true);
  assert.equal(first.trackingValid, true);
  const bodyLost = s.update([], [hand(.45, 'Right', 'Closed_Fist')], 1150, .05);
  assert.equal(bodyLost.trackingValid, true);
  assert.equal(bodyLost.turbo, true);
  const handLost = s.update(pose(.56, .2, .25), [], 1200, .05);
  assert.ok(handLost.verticalInput > .4, 'body altitude continues even when hand disappears');
  assert.equal(handLost.turbo, false);
  assert.equal(handLost.trackingValid, true);
});

test('course has ten ordered rings with varied altitudes, fair hitbox and safe river-relative clearance', () => {
  const c = new RaceCourse();
  assert.equal(c.ringDistances.length, RING_COUNT);
  assert.equal(RING_COUNT, 10);
  assert.equal(ACCEPT_RADIUS, RING_RADIUS);
  const minRingAlt = Math.min(...RING_ALTITUDES);
  const maxRingAlt = Math.max(...RING_ALTITUDES);
  assert.ok(maxRingAlt - minRingAlt >= 3, 'rings should have meaningful altitude variation');
  assert.ok(minRingAlt >= MIN_ALTITUDE + 1 && maxRingAlt <= MAX_ALTITUDE - 1);
  for (let d = 0; d <= c.length; d += 5) {
    const p = c.sample(d, new THREE.Vector3());
    assert.ok(p.y - Math.max(heightAt(p.x, p.z), waterY(p.z)) > 2);
  }
  assert.equal(c.sample(0, new THREE.Vector3()).y, DEFAULT_ALTITUDE);
  assert.ok(c.sample(c.length, new THREE.Vector3()).y > 14);
});

test('ring crossing is previous to current, fair inside visual radius only', () => {
  const g = gate(), hit = new THREE.Vector3();
  assert.equal(ringCrossing(new THREE.Vector3(0, 6, 1), new THREE.Vector3(0, 6, -1), g, hit), 'inside');
  assert.equal(ringCrossing(new THREE.Vector3(4.8, 6, 1), new THREE.Vector3(4.8, 6, -1), g, hit), 'inside');
  assert.equal(ringCrossing(new THREE.Vector3(5.8, 6, 1), new THREE.Vector3(5.8, 6, -1), g, hit), 'outside');
  assert.equal(ringCrossing(new THREE.Vector3(0, 6, -1), new THREE.Vector3(0, 6, 1), g, hit), null);
});

test('ring scoring supports both Strict mode and Arcade Flow mode with Gold/Moving rings & Orbs', () => {
  // Strict mode
  const c = new Checkpoints();
  c.flowMode = false;
  c.reset();
  assert.equal(cross(c, c.gates[0], c.gates[0].position.x + 6), 'miss');
  assert.equal(c.score, 0);
  assert.equal(c.index, 0);
  assert.equal(cross(c, c.gates[0]), 'ring');
  assert.equal(c.index, 1);
  assert.equal(c.collectedCount, 1);
  assert.equal(c.lastDetail.grade, 'PERFECT');
  assert.equal(c.gates[0].collected, true);
  assert.equal(cross(c, c.gates[0]), null);
  assert.equal(cross(c, c.gates[2]), null);
  assert.equal(cross(c, c.gates[1]), 'ring');
  assert.equal(c.collectedCount, 2);
  assert.equal(cross(c, c.finishGate), 'early-finish');

  // Arcade Flow mode: miss advances smoothly and still allows finishing
  const f = new Checkpoints();
  f.flowMode = true;
  f.reset();
  assert.equal(cross(f, f.gates[0], f.gates[0].position.x + 6), 'miss');
  assert.equal(f.index, 1);
  assert.equal(f.collectedCount, 0);
  assert.equal(cross(f, f.finishGate), 'finish');
  assert.equal(f.completed, true);

  // Moving rings animate over time & Gold rings exist
  assert.ok(RING_SPECS.filter(s => s.kind === 'gold').length >= 2);
  const movingIdx = f.gates.findIndex(g => g.moveAxis === 'x');
  assert.ok(movingIdx >= 0);
  f.reset();
  const baseX = f.gates[movingIdx].position.x;
  f.update(.6, new THREE.Vector3(0, 6, 60), true);
  assert.notEqual(f.gates[movingIdx].position.x, baseX);

  // Energy orb pickup
  f.reset();
  const orbPos = f.orbs[0].position.clone();
  f.setPrevious(orbPos.clone().add(new THREE.Vector3(0, 0, 2)));
  assert.equal(f.update(.05, orbPos, true), 'orb');
  assert.equal(f.orbs[0].collected, true);
});

test('finish requires all rings in strict mode and scores cleanly', () => {
  const c = new Checkpoints();
  c.flowMode = false;
  c.reset();
  for (const g of c.gates) assert.equal(cross(c, g), 'ring');
  assert.equal(c.collectedCount, 10);
  assert.equal(cross(c, c.finishGate, c.finishGate.position.x + 8), 'finish-outside');
  assert.equal(c.completed, false);
  assert.equal(cross(c, c.finishGate), 'finish');
  assert.equal(c.completed, true);
});

test('monotonic race timer, pause and MM:SS.CS format', () => {
  let now = 1000;
  const t = new RaceTimer(() => now);
  t.start(); now = 71000; assert.equal(t.elapsed, 70);
  t.pause(); now = 75000; assert.equal(t.elapsed, 70);
  t.resume(); now = 85000; assert.equal(t.elapsed, 80);
  t.stop(); now = 90000; assert.equal(t.elapsed, 80);
  assert.equal(formatRaceTime(84.5), '01:24.50');
  assert.equal(formatRaceTime(0), '00:00.00');
});

test('Scoring 2.0 tracks precision, combo multipliers, Gold/Turbo rings, Orbs, Clean Run and S+ grade', () => {
  assert.equal(gradeRingOffset(1.0, 5.4), 'PERFECT');
  assert.equal(gradeRingOffset(2.5, 5.4), 'GREAT');
  assert.equal(gradeRingOffset(4.5, 5.4), 'GOOD');
  assert.equal(comboMultiplier(1), 1);
  assert.equal(comboMultiplier(3), 1.5);
  assert.equal(comboMultiplier(7), 3);

  const tracker = new ScoreTracker();
  for (let i = 0; i < 10; i++) {
    tracker.recordRing('PERFECT', i === 3 || i === 7, i % 2 === 0, .95);
  }
  tracker.recordOrb();
  tracker.recordOrb();
  const res = tracker.finalize(16, 17.4);
  assert.equal(res.rings, 10);
  assert.equal(res.perfects, 10);
  assert.equal(res.maxStreak, 10);
  assert.equal(res.cleanRunBonus, 300);
  assert.equal(res.orbScore, 70);
  assert.equal(res.goldBonus, 300);
  assert.equal(res.turboBonus, 250);
  assert.ok(res.comboBonus > 1000);
  assert.equal(res.grade, 'S+');
  assert.equal(res.rating, 'GOLD');
  assert.equal(res.accuracy, 95);

  // Backwards-compatible calculateScore sanity
  assert.equal(calculateScore(10, 14).timeBonus, 400);
  assert.equal(calculateScore(10, 22).rating, 'SILVER');
  assert.equal(calculateScore(10, 26).rating, 'BRONZE');
});

test('Fist Boost 2.0 has surge kick, smooth acceleration, glide momentum, energy bar and Overdrive', () => {
  const f = new FlightController();
  f.reset();
  const start = f.position.clone();
  f.update(.5, { steering: 0, verticalInput: 0, turbo: false }, true);
  assert.ok(Math.abs(f.speed - FORWARD_SPEED) < .05);
  assert.ok(f.position.z < start.z);

  // Fist close gives immediate surge kick and accelerates toward TURBO_SPEED while draining boostEnergy
  f.update(.05, { steering: 0, verticalInput: 0, turbo: true }, true);
  assert.equal(f.turbo, true);
  assert.ok(f.speed > FORWARD_SPEED + 2.5, `expected instant surge kick, got ${f.speed}`);
  assert.ok(f.boostEnergy < 1);
  for (let i = 0; i < 40; i++) f.update(1 / 60, { steering: 0, verticalInput: 0, turbo: true }, true);
  assert.ok(f.speed > TURBO_SPEED - .6, `expected near TURBO_SPEED, got ${f.speed}`);

  // Open hand smoothly glides down instead of slamming instantly to FORWARD_SPEED, and recharges energy
  const speedAtRelease = f.speed;
  const energyAtRelease = f.boostEnergy;
  f.update(.05, { steering: 0, verticalInput: 0, turbo: false }, true);
  assert.ok(f.speed < speedAtRelease && f.speed > FORWARD_SPEED + 1, 'should glide smoothly on release');
  assert.ok(f.boostEnergy > energyAtRelease, 'should recharge energy when hand is open');

  // Dive-to-speed aerodynamics: diving builds extra forward momentum!
  f.reset();
  for (let i = 0; i < 30; i++) f.update(1 / 60, { steering: 0, verticalInput: -1, turbo: false }, true);
  assert.ok(f.speed > FORWARD_SPEED + .5, `diving should gain speed, got ${f.speed}`);

  // Ring Afterburner Overdrive pushes speed above TURBO_SPEED and refills energy
  f.reset();
  f.addBoostEnergy(.5, true);
  assert.equal(f.overdrive, true);
  assert.ok(f.speed >= TURBO_SPEED + OVERDRIVE_BONUS_SPEED - .01);

  // Lateral & vertical 90% response stay ultra-snappy (<135ms)
  f.reset();
  let lateral = null, vertical = null;
  for (let i = 1; i <= 40; i++) {
    f.update(1 / 60, { steering: 1, verticalInput: 1, turbo: false }, true);
    const ms = i * 1000 / 60;
    if (lateral === null && f.lateralVelocity >= .9 * MAX_LATERAL_SPEED) lateral = ms;
    if (vertical === null && f.verticalVelocity >= .9 * CLIMB_SPEED) vertical = ms;
  }
  assert.ok(lateral !== null && lateral < 130, `expected lateral T90 < 130ms, got ${lateral}ms`);
  assert.ok(vertical !== null && vertical < 135, `expected vertical T90 < 135ms, got ${vertical}ms`);
  assert.ok(f.yaw < 0 && f.roll < 0);

  f.reset();
  for (let i = 0; i < 40; i++) f.update(1 / 60, { steering: 0, verticalInput: 1, turbo: false }, true);
  assert.ok(f.verticalVelocity <= CLIMB_SPEED && f.verticalVelocity > CLIMB_SPEED - .15);
  f.reset();
  for (let i = 0; i < 40; i++) f.update(1 / 60, { steering: 0, verticalInput: -1, turbo: false }, true);
  assert.ok(f.verticalVelocity >= -DESCENT_SPEED && f.verticalVelocity < -DESCENT_SPEED + .15);
});

test('camera follow and look reach 90% within 180 ms', () => {
  assert.ok(CAMERA_POSITION_RATE >= 15 && CAMERA_LOOK_RATE >= 16);
  const f = new FlightController();
  f.reset();
  const c = new DroneCamera();
  c.snap(f);
  f.position.x += 5;
  const start = c.camera.position.x, target = f.position.x;
  let follow = null;
  for (let i = 1; i <= 40; i++) {
    c.update(1 / 60, f, false);
    if (follow === null && Math.abs(c.camera.position.x - target) <= .1 * (target - start)) follow = i * 1000 / 60;
  }
  assert.ok(follow !== null && follow < 180, `expected camera follow < 180ms, got ${follow}ms`);
  assert.ok(firstOrderT90(1 / CAMERA_LOOK_RATE) * 1000 < 150);
});

test('ground and boundary collide, decorative village does not; fast recovery preserves progress', () => {
  const f = new FlightController();
  f.reset();
  f.position.set(29, 14, -14);
  assert.equal(f.collisionAt(), null);
  f.position.y = -1;
  assert.equal(f.collisionAt(), 'ground');
  f.position.set(100, 100, -14);
  assert.equal(f.collisionAt(), 'boundary');

  f.reset();
  f.altitude = 8;
  f.checkpoint(4);
  const safe = f.safePosition.clone();
  f.position.set(100, 14, -14);
  f.recover();
  f.update(RECOVERY_DURATION, { steering: 0, verticalInput: 0, turbo: false }, true);
  assert.ok(f.position.distanceTo(safe) < .01);
  assert.equal(f.altitude, 8);
  assert.equal(f.recovering, false);
  f.reset();
  assert.equal(f.altitude, FLIGHT_HEIGHT);
});
