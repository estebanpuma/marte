# Paisaje de Marte — Vite + Three.js

## Contexto
`H:\esteban\claude_course` está vacía. El usuario quiere una escena de Marte "de película" (dunas, rocas, cielo caramelo con polvo, sol de tarde cálido con sombras suaves, Fobos y Deimos), viéndose en vivo en el navegador de Cursor en <2 min, más un `npm run check` (Playwright + Chrome instalado, headless) que capture pantalla y liste errores de consola. Máx. 3 rondas de mejora.

Entorno verificado: Node 26.14, npm 11.21, Chrome en `C:\Program Files\Google\Chrome\Application\chrome.exe`, puerto 5173 libre.

## Paso 0 — Guardar el plan
Copiar este plan tal cual a `H:\esteban\claude_course\plan.md` (pedido por el usuario).

## Paso 1 — Arranque rápido (objetivo: algo visible <2 min)
Scaffold manual (sin `npm create vite` interactivo):
- `package.json` (type module) con scripts `dev: vite --port 5173 --strictPort`, `build`, `check: node scripts/check.mjs`.
- `npm i three` + `npm i -D vite playwright-core` (`playwright-core` **no descarga navegadores**).
- `index.html` (canvas a pantalla completa) + `src/main.js` con una v1 ya decente: terreno con ruido (`ImprovedNoise` de `three/examples/jsm/math`), cielo degradado caramelo, `DirectionalLight` cálida baja + sombras, niebla, dos lunas.
- Levantar `npm run dev` en background inmediatamente y avisar la URL `http://localhost:5173`.

## Paso 2 — `npm run check` (`scripts/check.mjs`)
- `chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader'] })` para WebGL sin GPU.
- Comprueba que el dev server responde (si no, error claro).
- Recoge `console` (error/warning), `pageerror`, `requestfailed`.
- Espera `window.__marsReady === true` (lo pone `main.js` tras ~30 frames) con timeout, luego guarda `screenshots/check.png` (1600×900).
- Imprime resumen; exit code 1 si hay errores.

## Paso 3 — Mejoras "de película" (archivos en `src/`)
- `terrain.js`: plano grande muy subdividido; dunas = ruido direccional (crestas tipo ridged) + fBm; color por vértice (ocres/óxidos, crestas más claras), normales recalculadas; `MeshStandardMaterial` rugoso.
- `rocks.js`: icosaedros deformados con ruido, `InstancedMesh` en 2–3 tamaños, apoyados en la altura del terreno, castShadow/receiveShadow.
- `sky.js`: esfera con `ShaderMaterial` — degradado caramelo/butterscotch en horizonte → marrón polvoriento arriba, halo del sol (el atardecer marciano azulado alrededor del sol como detalle realista), polvo/neblina cerca del horizonte.
- `moons.js`: Fobos (más grande, irregular) y Deimos (pequeño) con geometría deformada, iluminados por el sol, ubicados dentro del encuadre.
- `dust.js`: partículas de polvo flotando con deriva de viento.
- `main.js`: renderer con `ACESFilmicToneMapping`, sRGB, `PCFSoftShadowMap` (shadow map 4096, cámara de sombra ajustada), `HemisphereLight` cálida, `FogExp2` color caramelo, cámara baja con deriva cinematográfica lenta + `OrbitControls`; post-proceso `EffectComposer` + `UnrealBloomPass` sutil + `OutputPass`; `resize`.

## Verificación (máx. 3 rondas)
Tras v1 y tras cada mejora grande: `npm run check` → leer `screenshots/check.png` con Read y la lista de errores → corregir. Listo cuando: 0 errores de consola y la captura muestra dunas, rocas, cielo caramelo con polvo, sol cálido con sombras suaves y ambas lunas. El dev server sigue corriendo para Cursor (Vite HMR recarga solo).
