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
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[console.error] ${m.text()}`);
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
await page.screenshot({ path: OUT });
await browser.close();

for (const f of failed) {
  if (f.why === 'net::ERR_ABORTED' && loaded.has(f.url)) warnings.push(`[abortada pero cargada] ${f.url}`);
  else errors.push(`[requestfailed] ${f.url} — ${f.why}`);
}

console.log(`Captura: ${OUT}  (escena lista: ${ready ? 'sí' : 'no'})`);
if (warnings.length) console.log(`\nAvisos (${warnings.length}):\n` + warnings.join('\n'));
if (errors.length) {
  console.log(`\n✖ Errores (${errors.length}):\n` + errors.join('\n'));
  process.exit(1);
}
console.log('\n✔ Sin errores de consola');
