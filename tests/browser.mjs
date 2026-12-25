import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
  args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errors = [], external = [];
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => {
  const url = r.url();
  if (/^https?:/.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) external.push(url);
});
const base = process.env.BASE_URL || 'http://localhost:5173';
const wait = ms => page.waitForTimeout(ms);
const state = () => page.evaluate(() => window.__SKYRUN__.diagnostics);
const ready = () => page.waitForFunction(() => window.__SKYRUN__?.tracker.ready, null, { timeout: 60000 });
const pose = (x = .5) => `(() => { const p = Array.from({length:33}, () => ({x:.5,y:.5,visibility:1})); p[11]={x:${x}-.1,y:.3,visibility:1}; p[12]={x:${x}+.1,y:.3,visibility:1}; p[23]={x:${x}-.1,y:.7,visibility:1}; p[24]={x:${x}+.1,y:.7,visibility:1}; return p; })()`;
const hand = (y = .5, label = 'Right', gesture = 'Open_Palm', confidence = .9, gestureConfidence = .9) => `(() => { const p = Array.from({length:21}, (_,i) => ({x:.5+(i%5)*.025,y:${y}+(i%4)*.015,visibility:0})); p[0]={x:.5,y:${y}+.08,visibility:0}; p[5]={x:.43,y:${y}-.04,visibility:0}; p[9]={x:.5,y:${y}-.08,visibility:0}; p[13]={x:.57,y:${y}-.04,visibility:0}; p[17]={x:.62,y:${y},visibility:0}; return {landmarks:p,handedness:'${label}',confidence:${confidence},gesture:'${gesture}',gestureConfidence:${gestureConfidence}}; })()`;
const synthetic = async (body = pose(), hands = `[${hand()}]`) => page.evaluate(({ body, hands }) => {
  const g = window.__SKYRUN__;
  window.__syntheticPose = eval(body);
  window.__syntheticHands = eval(hands);
  g.pose = () => window.__syntheticPose;
  g.hands = () => window.__syntheticHands;
}, { body, hands });
const setBody = expression => page.evaluate(code => { window.__syntheticPose = eval(code); }, expression);
const setHands = expression => page.evaluate(code => { window.__syntheticHands = eval(code); }, expression);
const openSettings = async () => { await page.locator('#hero-settings').click(); await page.locator('#settings-title').waitFor(); };
const range = (id, value) => page.locator(`#${id}`).evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const assertCanvas = async () => page.waitForFunction(() => {
  const g = window.__SKYRUN__, c = document.querySelector('#world'), m = document.querySelector('#main-view'), r = g.renderer.renderer.getPixelRatio();
  return c.width === Math.floor(m.clientWidth * r) && c.height === Math.floor(m.clientHeight * r) && Math.abs(g.camera.camera.aspect - m.clientWidth / m.clientHeight) < .001;
}, null, { timeout: 15000 });

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__SKYRUN__ && document.querySelector('#loading').classList.contains('finished'));
  assert.deepEqual(await page.locator('.hero-buttons button').allTextContents().then(a => a.map(s => s.trim())), ['PLAY', 'SETTINGS', 'HOW TO PLAY']);
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth, innerHeight]), [1100, 700, 1100, 700]);
  const layout = await page.evaluate(() => {
    const m = document.querySelector('#main-view').getBoundingClientRect(), c = document.querySelector('#camera-card').getBoundingClientRect(), v = document.querySelector('#camera-view').getBoundingClientRect();
    return { main: m.width, sidebar: c.width, x: c.x, mainRight: m.right, ratio: v.width / v.height, fit: getComputedStyle(document.querySelector('#landmarks')).objectFit, grid: getComputedStyle(document.querySelector('#app')).display };
  });
  assert.equal(layout.grid, 'grid'); assert.ok(layout.main >= 700 && layout.main <= 780); assert.ok(layout.sidebar >= 320 && layout.sidebar <= 360); assert.ok(layout.x >= layout.mainRight - 1); assert.ok(Math.abs(layout.ratio - 4 / 3) < .02); assert.equal(layout.fit, 'contain'); await assertCanvas();
  console.log('PASS menu, independent grid, 4:3 contain preview and main canvas');

  await page.locator('#controls').click();
  assert.equal(await page.locator('.steps article').count(), 3);
  assert.ok((await page.locator('.persian-instruction').textContent()).includes('توربو'));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal-root').getAttribute('class'), '');
  console.log('PASS illustrated Persian body/hand/turbo instructions and Escape');
  await page.evaluate(() => window.__SKYRUN__.settings.change({ quality: 'low' }));

  await page.locator('#camera-toggle').click();
  await ready();
  await page.waitForFunction(() => window.__SKYRUN__.tracker.poseFps > 0 && window.__SKYRUN__.tracker.handFps > 0, null, { timeout: 60000 });
  assert.equal((await state()).worker, true); assert.equal((await state()).camera, true); assert.ok((await state()).latency > 0); assert.ok((await state()).handLatency > 0); assert.equal((await state()).delegates.pose, 'CPU'); assert.equal((await state()).delegates.hand, 'CPU');
  console.log('PASS shared fake webcam, parallel Pose + HandLandmarker workers and CPU fallback');

  await openSettings();
  await page.selectOption('#bodySensitivity', 'high');
  await page.selectOption('#handSensitivity', 'low');
  await page.selectOption('#quality', 'low');
  await page.selectOption('#trackingFps', '20');
  await range('normalSpeed', 7.5);
  await range('turboSpeed', 15);
  await range('bodySmoothing', .1);
  await range('handSmoothing', .09);
  await page.check('#invertSteering');
  await page.uncheck('#preview');
  assert.equal(await page.locator('#camera-view').isVisible(), false);
  await page.uncheck('#sound');
  await range('volume', .65);
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__SKYRUN__);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.bodySensitivity), 'high');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.trackingFps), 20);
  await openSettings();
  await page.locator('#reset-settings').click();
  assert.deepEqual(await page.evaluate(() => window.__SKYRUN__.settings.data), {
    bodySensitivity: 'medium', handSensitivity: 'medium', bodySmoothing: .06, handSmoothing: .07, trackingFps: 24, normalSpeed: 8.5, turboSpeed: 13.5, invertSteering: false, quality: 'medium', volume: .3, sound: true, preview: true, deviceId: '',
  });
  await page.locator('.close-modal').first().click();
  await page.evaluate(() => window.__SKYRUN__.settings.change({ quality: 'low' }));
  console.log('PASS settings, v2 defaults, persistence and restore defaults');

  // Fast 1-step calibration: two hands visible -> higher hand (Right at y=.35) auto-locks without deadlock!
  await page.locator('#camera-toggle').click();
  await ready();
  await page.locator('#start').click();
  await synthetic(pose(), `[${hand(.35, 'Right')},${hand(.68, 'Left')}]`);
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'countdown', null, { timeout: 5000 });
  assert.equal((await state()).selectedHand, 'Right');
  assert.equal(await page.locator('#calibration-title').textContent(), 'عالیه! آماده پرواز شو.');
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'race', null, { timeout: 5000 });
  console.log('PASS fast 1-step calibration, two-hand higher-hand auto-pick and 1.5s countdown');

  await setBody(pose(.62));
  await page.waitForFunction(() => window.__SKYRUN__.steering.value > .4, null, { timeout: 5000 });
  await setBody(pose(.38));
  await page.waitForFunction(() => window.__SKYRUN__.steering.value < -.4, null, { timeout: 5000 });
  await setBody(pose(.505));
  await page.waitForFunction(() => Math.abs(window.__SKYRUN__.steering.value) < .1, null, { timeout: 5000 });
  await setBody(pose());
  console.log('PASS snappy body steering & dead zone');

  let altitude = (await state()).altitude;
  await setHands(`[${hand(.20, 'Right')}]`);
  await page.waitForFunction(a => window.__SKYRUN__.flight.altitude > a + .2, altitude, { timeout: 5000 });
  altitude = (await state()).altitude;
  await setHands(`[${hand(.55, 'Right')}]`);
  await page.waitForFunction(a => window.__SKYRUN__.flight.altitude < a - .2, altitude, { timeout: 5000 });
  await setHands(`[${hand(.35, 'Right', 'Closed_Fist')}]`);
  await page.waitForFunction(() => window.__SKYRUN__.flight.turbo, null, { timeout: 5000 });
  assert.ok((await state()).speed > 13);
  await setHands(`[${hand(.35, 'Right', 'Open_Palm')}]`);
  await page.waitForFunction(() => !window.__SKYRUN__.flight.turbo, null, { timeout: 5000 });
  console.log('PASS agile altitude control and fast fist turbo');

  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log('PASS no external runtime requests or browser errors');
} finally {
  await browser.close();
}
