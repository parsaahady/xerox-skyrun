import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const base = process.env.BASE_URL || 'http://localhost:5173';
const wait = ms => page.waitForTimeout(ms);
const state = () => page.evaluate(() => window.__SKYRUN__.diagnostics);
const ready = () => page.waitForFunction(() => window.__SKYRUN__?.tracker.ready, null, { timeout: 60000 });
const pose = (x = .5, wrist = x) => `(() => { const p = Array.from({length:33}, () => ({x:.5,y:.5,visibility:1})); p[11]={x:${x}-.1,y:.3,visibility:1}; p[12]={x:${x}+.1,y:.3,visibility:1}; p[23]={x:${x}-.1,y:.7,visibility:1}; p[24]={x:${x}+.1,y:.7,visibility:1}; p[15]={x:.1,y:.4,visibility:1}; p[16]={x:${wrist},y:.4,visibility:1}; return p; })()`;
const inject = expression => page.evaluate(code => { window.__SKYRUN__.pose = () => eval(code); }, expression);
const openSettings = async () => { await page.locator('#hero-settings').click(); await page.locator('#settings-title').waitFor(); };
try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__SKYRUN__ && document.querySelector('#loading').classList.contains('finished'));
  assert.deepEqual(await page.locator('.hero-buttons button').allTextContents().then(a => a.map(s => s.trim())), ['PLAY', 'SETTINGS', 'HOW TO PLAY']);
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth, innerHeight]), [1100, 700, 1100, 700]);
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#world').width, document.querySelector('#world').height]), [1100, 700]);
  console.log('PASS menu, canvas, no scrollbars');

  await page.locator('#controls').click();
  assert.equal(await page.locator('.steps article').count(), 3);
  assert.equal(await page.locator('.persian-instruction').textContent(), 'بدنت رو به چپ و راست حرکت بده تا کوادکوپتر رو کنترل کنی!');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal-root').getAttribute('class'), '');
  console.log('PASS illustrated Persian instructions and Escape');

  await page.locator('#camera-toggle').click();
  await ready();
  assert.equal((await state()).worker, true);
  assert.equal((await state()).camera, true);
  console.log('PASS local Pose Lite worker and fake webcam');

  await openSettings();
  assert.deepEqual(await page.locator('#controlMode option').evaluateAll(a => a.map(o => o.value)), ['body', 'hand']);
  await page.selectOption('#controlMode', 'hand');
  await page.selectOption('#sensitivity', 'high');
  await page.selectOption('#quality', 'low');
  await page.uncheck('#preview'); await page.uncheck('#sound');
  await page.locator('#volume').evaluate(el => { el.value = '0.65'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const devices = await page.locator('#deviceId option').evaluateAll(a => a.map(o => o.value));
  const selectedDevice = devices.find(v => v) || '';
  if (selectedDevice) await page.selectOption('#deviceId', selectedDevice);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.controlMode), 'hand');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.sensitivity), 'high');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.renderer.quality), 'low');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.audio.muted), true);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.audio.volume), .65);
  assert.equal(await page.locator('#camera-card').evaluate(el => el.classList.contains('preview-hidden')), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal-root').getAttribute('class'), '');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__SKYRUN__);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.controlMode), 'hand');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.sensitivity), 'high');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.quality), 'low');
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.preview), false);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.sound), false);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.volume), .65);
  assert.equal(await page.evaluate(() => window.__SKYRUN__.settings.data.deviceId), selectedDevice);
  await openSettings(); await page.locator('#reset-settings').click();
  assert.deepEqual(await page.evaluate(() => window.__SKYRUN__.settings.data), { controlMode: 'body', sensitivity: 'medium', quality: 'medium', volume: .3, sound: true, preview: true, deviceId: '' });
  await page.locator('.close-modal').first().click();
  assert.equal(await page.locator('#modal-root').getAttribute('class'), '');
  assert.equal(await page.locator('#camera-card').evaluate(el => getComputedStyle(el).resize), 'both');
  const card = await page.locator('#camera-card').boundingBox(); await page.mouse.move(card.x + card.width - 3, card.y + card.height - 3); await page.mouse.down(); await page.mouse.move(card.x + card.width + 18, card.y + card.height + 18, { steps: 6 }); await page.mouse.up();
  const resized = await page.locator('#camera-card').boundingBox(); assert.ok(resized.width > card.width && resized.height > card.height);
  await page.evaluate(() => window.__SKYRUN__.settings.change({ quality: 'low' }));
  console.log('PASS settings changes, persistence, restore, close and resizable preview');

  await page.locator('#camera-toggle').click(); await ready();
  await page.locator('#start').click();
  await inject(pose(.5));
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'countdown', { timeout: 15000 });
  assert.equal(await page.locator('#calibration-title').textContent(), 'عالیه! آماده پرواز شو.');
  assert.equal(await page.locator('#countdown').textContent(), '3');
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'race', { timeout: 15000 });
  console.log('PASS calibration and 3-second countdown');

  const x0 = (await state()).position[0];
  await inject(pose(.62)); await wait(2400); const right = (await state()).position[0];
  assert.ok(right > x0 + .05); assert.ok((await state()).steering > 0);
  await inject(pose(.38)); await page.waitForFunction(() => window.__SKYRUN__.steering.value < -.3 && window.__SKYRUN__.flight.lateralVelocity < 0, null, { timeout: 12000 }); const beforeLeft = (await state()).position[0]; await wait(1500); const left = (await state()).position[0];
  assert.ok(left < beforeLeft); assert.ok((await state()).steering < 0);
  await inject(pose(.51)); await wait(2400); assert.ok(Math.abs((await state()).steering) < .2);
  await inject('[]'); await wait(1700); assert.equal((await state()).steering, 0);
  console.log('PASS body right/left, dead zone and tracking loss');

  await page.keyboard.press('Escape'); assert.equal((await state()).paused, true);
  const pausedTime = (await state()).timer; await wait(400); assert.equal((await state()).timer, pausedTime);
  await page.locator('#pause-settings').click(); await page.uncheck('#sound'); await page.locator('#volume').evaluate(el => { el.value = '0.5'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.equal(await page.evaluate(() => window.__SKYRUN__.audio.master.gain.value), 0);
  await page.check('#sound'); assert.equal(await page.evaluate(() => window.__SKYRUN__.audio.master.gain.value), .5);
  await page.locator('#volume').evaluate(el => { el.value = '0.3'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await page.keyboard.press('Escape'); assert.equal((await state()).paused, false);
  console.log('PASS pause, timer and immediate audio settings');

  const ringResult = await page.evaluate(() => { const g = window.__SKYRUN__; g.paused = true; g.checkpoints.reset(); const cross = (gate, x = gate.position.x) => { g.checkpoints.setPrevious(gate.position.clone().setZ(gate.position.z + 1).setX(x)); return g.checkpoints.update(.016, gate.position.clone().setZ(gate.position.z - 1).setX(x), true); }; const out = cross(g.checkpoints.gates[0], g.checkpoints.gates[0].position.x + 5); const first = cross(g.checkpoints.gates[0]); const duplicate = cross(g.checkpoints.gates[0]); const early = cross(g.checkpoints.finishGate); const data = { out, first, duplicate, early, score: g.checkpoints.score, index: g.checkpoints.index, completed: g.checkpoints.completed }; g.paused = false; return data; });
  assert.deepEqual(ringResult, { out: 'miss', first: 'ring', duplicate: null, early: 'early-finish', score: 100, index: 1, completed: false });
  console.log('PASS browser exact crossing, outside, duplicate and early finish');

  await page.evaluate(() => { const g = window.__SKYRUN__; g.checkpoints.reset(); for (const gate of g.checkpoints.gates) { g.checkpoints.setPrevious(gate.position.clone().setZ(gate.position.z + 1)); g.checkpoints.update(.016, gate.position.clone().setZ(gate.position.z - 1), true); } g.flight.checkpoint(4); g.flight.position.y = -1; });
  await page.waitForFunction(() => window.__SKYRUN__.flight.recovering, null, { timeout: 15000 });
  await page.waitForFunction(() => !window.__SKYRUN__.flight.recovering, null, { timeout: 15000 });
  assert.equal((await state()).rings, 10); assert.equal((await state()).score, 1000); assert.equal(await page.evaluate(() => window.__SKYRUN__.flight.recovering), false);
  assert.ok((await state()).position[1] >= 14);
  console.log('PASS ground recovery preserves rings and score');

  await page.evaluate(() => { const g = window.__SKYRUN__; const f = g.checkpoints.finishGate.position; g.flight.distance = g.flight.course.length - .05; g.flight.position.copy(f); g.flight.position.z += .05; g.checkpoints.setPrevious(g.flight.position); });
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'finished', { timeout: 15000 });
  assert.equal(await page.locator('#result-title').textContent(), 'Beautiful flying.');
  assert.equal((await state()).score, 1000); const stopped = (await state()).timer; await wait(500); assert.equal((await state()).timer, stopped);
  assert.equal(await page.locator('#play-again').count(), 1); assert.equal(await page.locator('#main-menu').count(), 1);
  console.log('PASS finish, result and stopped timer');

  await page.locator('#play-again').click(); assert.equal((await state()).rings, 0); assert.equal((await state()).score, 0); assert.equal((await state()).timer, 0);
  await page.locator('#calibration-cancel').click(); assert.equal((await state()).camera, false); assert.equal((await state()).ready, false);
  console.log('PASS restart reset and camera stop on exit');

  await openSettings(); await page.selectOption('#controlMode', 'hand'); await page.keyboard.press('Escape');
  await page.locator('#camera-toggle').click(); await ready(); await page.locator('#start').click(); await inject(pose(.5, .7));
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'countdown', null, { timeout: 15000 });
  await page.waitForFunction(() => window.__SKYRUN__.phase === 'race', null, { timeout: 15000 });
  await inject(pose(.5, .8)); await wait(2400); assert.ok((await state()).steering > 0);
  await inject(pose(.5, .6)); await wait(3000); assert.ok((await state()).steering < 0);
  await page.keyboard.press('Escape'); await page.locator('#return-menu').click();
  console.log('PASS one-hand right wrist direction in the browser');

  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForFunction(() => { const g = window.__SKYRUN__, c = document.querySelector('#world'), r = g.renderer.renderer.getPixelRatio(); return c.width === Math.round(800 * r) && c.height === Math.round(600 * r); }, null, { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#world').clientWidth, document.querySelector('#world').clientHeight]), [800, 600]);
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#world').width, document.querySelector('#world').height]), await page.evaluate(() => [Math.round(800 * window.__SKYRUN__.renderer.renderer.getPixelRatio()), Math.round(600 * window.__SKYRUN__.renderer.renderer.getPixelRatio())]));
  assert.equal(await page.evaluate(() => window.__SKYRUN__.camera.camera.aspect), 800 / 600);
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), [800, 600]);
  assert.deepEqual(errors, []);
  console.log('PASS ResizeObserver, aspect and no browser errors');
} finally { await browser.close(); }
