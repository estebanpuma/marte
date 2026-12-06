// npm run check — abre la escena en Chrome invisible (tu Chrome instalado, sin descargar navegadores),
// guarda una captura y lista errores de consola. Requiere que `npm run dev` esté corriendo.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL = process.env.CHECK_URL || 'http://localhost:5173/';
const OUT = 'screenshots/check.png';

try {
  const r = await fetch(URL);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
} catch (e) {
  console.error(`✖ El servidor no responde en ${URL} (${e.message}). Ejecuta primero: npm run dev`);
  process.exit(2);
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const errors = [];
const warnings = [];
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'log' || m.type() === 'info') logs.push(m.text());
  else if (m.type() === 'error') errors.push(`[console.error] ${m.text()}`);
  // "GL Driver Message ... ReadPixels" lo produce el propio Chrome headless (SwiftShader) al capturar: se ignora.
  else if (m.type() === 'warning' && !m.text().includes('GL Driver Message')) warnings.push(`[console.warn] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
// Un ERR_ABORTED intermitente de Chrome no es error si ese mismo recurso sí se cargó (2xx) en otra petición.
const loaded = new Set();
const failed = [];
page.on('response', (r) => { if (r.ok()) loaded.add(r.url()); });
page.on('requestfailed', (r) => failed.push({ url: r.url(), why: r.failure()?.errorText }));

await page.goto(URL, { waitUntil: 'load' });
let ready = true;
try {
  await page.waitForFunction(() => window.__marsReady === true, null, { timeout: 60000 });
} catch {
  ready = false;
  errors.push('[timeout] la escena no marcó window.__marsReady en 60 s');
}
await page.waitForTimeout(500);
mkdirSync('screenshots', { recursive: true });

// Prueba de manejo: si hay rover, mantiene W (y un rato A) y comprueba que avanza y deja huellas.
let drive = null;
if (ready && (await page.evaluate(() => !!window.__rover))) {
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now();
    const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : res(n / 2); }; requestAnimationFrame(f); }));
  const before = await page.evaluate(() => window.__rover.state);
  await page.mouse.click(800, 450);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2500);
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyA');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => window.__rover.state);
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  drive = { fps, moved, turned: after.yaw - before.yaw, tracks: after.tracks };
  if (moved < 0.5) errors.push(`[manejo] el rover no avanzó con W (se movió ${moved.toFixed(2)} m)`);
  if (after.tracks < 1) errors.push('[manejo] el rover no dejó huellas');
}
await page.screenshot({ path: OUT });
if (drive) {
  // vista lateral cercana para revisar orientación y escala del rover
  await page.evaluate(() => Object.assign(window.__follow, { orbit: Math.PI / 2, dist: 7, height: 1.6 }));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'screenshots/rover-side.png' });
  const wt = (await page.evaluate(() => window.__rover.state)).wheelTurns;
  if (wt < 0.5) errors.push(`[ruedas] las ruedas no giraron (${wt.toFixed(2)} rad)`);
  drive.wheelTurns = wt;
}

// Mantiene W durante `ms` y va muestreando el estado del rover.
async function holdW(ms, onSample) {
  await page.keyboard.down('KeyW');
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await page.waitForTimeout(150);
    await onSample(await page.evaluate(() => window.__rover.state));
  }
  await page.keyboard.up('KeyW');
}

// Prueba de rocas 1: contra una roca alta debe detenerse sin atravesarla.
let rockStop = null, rockClimb = null;
if (drive) {
  const rock = await page.evaluate(() => {
    const s = window.__rover.state;
    return window.__rover.colliders
      .filter((c) => c.top - c.base > 1.2 && c.r > 0.8 && c.r < 3)
      .sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
  });
  if (rock) {
    const yaw = Math.random() * Math.PI * 2;
    const sx = rock.x - Math.sin(yaw) * (rock.r + 5), sz = rock.z - Math.cos(yaw) * (rock.r + 5);
    await page.evaluate(([x, z, y]) => window.__rover.teleport(x, z, y), [sx, sz, yaw]);
    await page.evaluate(() => Object.assign(window.__follow, { orbit: Math.PI / 2.3, dist: 9, height: 2.5 }));
    let blocked = false, minDist = Infinity;
    await holdW(9000, (s) => {
      blocked ||= s.blocked;
      minDist = Math.min(minDist, Math.hypot(s.x - rock.x, s.z - rock.z));
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'screenshots/rock-stop.png' });
    const H = rock.top - rock.base;
    // contorno real de la roca en dirección al rover; el frente del rover está a ~1.36 m de su centro
    const rDir = await page.evaluate((c) => { const s = window.__rover.state;
      return window.__rover.rockRadiusToward(window.__rover.colliders.find((k) => k.x === c.x && k.z === c.z), s.x - c.x, s.z - c.z); }, rock);
    const gap = minDist - rDir - 1.36;
    rockStop = { H, r: rDir, minDist, blocked, gap };
    if (!blocked || gap < -0.25) errors.push(`[rocas] el rover atravesó o no se detuvo ante una roca de ${H.toFixed(1)} m (hueco frente-roca ${gap.toFixed(2)} m)`);
  }

  // Prueba de rocas 2: una roca baja bajo las ruedas izquierdas debe treparse (la rueda sube).
  const small = await page.evaluate(() => {
    const s = window.__rover.state;
    return window.__rover.colliders
      .filter((c) => c.top - c.base > 0.2 && c.top - c.base < 0.42 && c.r > 0.25)
      .filter((c) => !window.__rover.colliders.some((o) => o !== c && o.top - o.base > 0.42 && Math.hypot(o.x - c.x, o.z - c.z) < o.r + 10))
      .sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
  });
  if (small) {
    const th = await page.evaluate(() => window.__rover.trackHalf);
    const yaw = 0; // hacia +Z; la izquierda del rover es +X
    await page.evaluate(([x, z, y]) => window.__rover.teleport(x, z, y), [small.x - th, small.z - 4, yaw]);
    await page.evaluate(() => Object.assign(window.__follow, { orbit: -Math.PI / 2, dist: 7, height: 1.4 }));
    let maxLift = 0, shot = false, blocked = false;
    await holdW(9000, async (s) => {
      maxLift = Math.max(maxLift, s.lift);
      blocked ||= s.blocked;
      if (!shot && s.lift > 0.15) { shot = true; await page.screenshot({ path: 'screenshots/rock-climb.png' }); }
    });
    const end = await page.evaluate(() => window.__rover.state);
    rockClimb = { H: small.top - small.base, maxLift, passed: end.z - small.z, blocked };
    if (maxLift < 0.1) errors.push(`[rocas] el rover no trepó la roca baja de ${rockClimb.H.toFixed(2)} m (subida máx. ${maxLift.toFixed(2)} m)`);
    if (blocked) errors.push('[rocas] el rover se bloqueó con una roca baja que debía trepar');
  }
}
await browser.close();

for (const f of failed) {
  if (f.why === 'net::ERR_ABORTED' && loaded.has(f.url)) warnings.push(`[abortada pero cargada] ${f.url}`);
  else errors.push(`[requestfailed] ${f.url} — ${f.why}`);
}

console.log(`Captura: ${OUT}  (escena lista: ${ready ? 'sí' : 'no'})`);
if (logs.length) console.log(`\nConsola de la página:\n` + logs.join('\n'));
if (drive) console.log(`\nManejo (${drive.fps.toFixed(1)} FPS en Chrome headless): avanzó ${drive.moved.toFixed(1)} m, giró ${(drive.turned * 180 / Math.PI).toFixed(0)}°, ${drive.tracks} huellas, ruedas giraron ${drive.wheelTurns?.toFixed(1)} rad`);
if (rockStop) console.log(`Roca alta (${rockStop.H.toFixed(1)} m de alto): ${rockStop.blocked ? 'se detuvo' : 'NO se detuvo'}, hueco entre el frente y la roca ${rockStop.gap.toFixed(2)} m → screenshots/rock-stop.png`);
if (rockClimb) console.log(`Roca baja (${rockClimb.H.toFixed(2)} m): la rueda subió hasta ${rockClimb.maxLift.toFixed(2)} m, ${rockClimb.blocked ? 'se bloqueó' : 'pasó por encima'} → screenshots/rock-climb.png`);
if (warnings.length) console.log(`\nAvisos (${warnings.length}):\n` + warnings.join('\n'));
if (errors.length) {
  console.log(`\n✖ Errores (${errors.length}):\n` + errors.join('\n'));
  process.exit(1);
}
console.log('\n✔ Sin errores de consola');
