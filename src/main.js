import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createTerrain, groundHeight, CAMERA_XZ } from './terrain.js';
import { createRover } from './rover.js';
import { createRocks } from './rocks.js';
import { createSky } from './sky.js';
import { createMoons } from './moons.js';
import { createDust } from './dust.js';

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();

// ---------- Sol de tarde ----------
// Sol bajo y lateral-frontal: queda en cuadro y raspa las dunas con sombras largas.
const sunDir = new THREE.Vector3(-0.95, 0.12, -1).normalize();
const sky = createSky(sunDir);
scene.add(sky.mesh);

// Niebla con el mismo color (lineal) que el horizonte del cielo para fundir el borde.
const fogColor = new THREE.Color().setRGB(0.6, 0.26, 0.085);
scene.fog = new THREE.FogExp2(fogColor, 0.0036);

const sun = new THREE.DirectionalLight(0xffb878, 5.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.radius = 6;          // penumbra suave
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, near: 1, far: 900 });
scene.add(sun, sun.target);

// Luz ambiente cálida: el cielo polvoriento rellena las sombras de tono caramelo.
// (moderada, para que las sombras del sol se lean)
scene.add(new THREE.HemisphereLight(0xe8a66a, 0x5a2a16, 0.7));

// ---------- Mundo ----------
scene.add(createTerrain());
const rocks = createRocks();
scene.add(rocks.group);
const moons = createMoons();
scene.add(moons.group);
// ---------- Rover (arranca en la cresta, mirando al campo de dunas) ----------
const startYaw = Math.atan2(-25, -160);
const start = { x: CAMERA_XZ.x + Math.sin(startYaw) * 8, z: CAMERA_XZ.z + Math.cos(startYaw) * 8, yaw: startYaw };
let rover = null;
createRover({ ...start, colliders: rocks.colliders }).then((r) => {
  rover = r;
  scene.add(r.root, r.tracks);
  snapCamera();
}).catch((e) => console.error('No se pudo cargar el rover:', e));

// ---------- Cámara de seguimiento ----------
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 4000);
// Arrastrar con el mouse gira la cámara alrededor del rover; la rueda acerca/aleja.
const follow = { dist: 9, height: 3.4, orbit: 0, drag: null };
window.__follow = follow; // usado por npm run check para una vista lateral
renderer.domElement.addEventListener('pointerdown', (e) => (follow.drag = { x: e.clientX, orbit: follow.orbit, h: follow.height }));
addEventListener('pointerup', () => (follow.drag = null));
addEventListener('pointermove', (e) => {
  if (!follow.drag) return;
  follow.orbit = follow.drag.orbit - (e.clientX - follow.drag.x) * 0.005;
});
renderer.domElement.addEventListener('wheel', (e) => {
  follow.dist = THREE.MathUtils.clamp(follow.dist * (e.deltaY > 0 ? 1.1 : 0.9), 4.5, 40);
  follow.height = follow.dist * 0.38;
}, { passive: true });

const camWanted = new THREE.Vector3(), lookWanted = new THREE.Vector3(), look = new THREE.Vector3();
function followTarget() {
  const s = rover ? rover.state : start;
  const a = s.yaw + follow.orbit;
  const gy = groundHeight(s.x, s.z);
  camWanted.set(s.x - Math.sin(a) * follow.dist, gy + follow.height, s.z - Math.cos(a) * follow.dist);
  camWanted.y = Math.max(camWanted.y, groundHeight(camWanted.x, camWanted.z) + 1.2);
  lookWanted.set(s.x + Math.sin(a) * 12, gy + 1.2, s.z + Math.cos(a) * 12);
}
function snapCamera() {
  followTarget();
  camera.position.copy(camWanted);
  look.copy(lookWanted);
  camera.lookAt(look);
}
snapCamera();

const dust = createDust(camera.position);
scene.add(dust.points);

// Sol: posición y caja de sombras siguen al rover.
function placeSun() {
  const s = rover ? rover.state : start;
  const center = new THREE.Vector3(s.x, groundHeight(s.x, s.z), s.z);
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(sunDir, 450);
}

// ---------- Post-proceso ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.7, 0.9);
composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float vig = smoothstep(0.85, 0.25, length(d * vec2(1.25, 1.0)));
      c.rgb *= mix(0.62, 1.0, vig);
      c.rgb += (h(vUv * 1000.0 + uTime) - 0.5) * 0.012;  // grano de película
      gl_FragColor = c;
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ---------- Bucle ----------
const timer = new THREE.Timer();
let frames = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  const t = timer.getElapsed();

  if (rover) rover.update(dt);
  followTarget();
  const k = 1 - Math.exp(-dt * 4);
  camera.position.lerp(camWanted, k);
  camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 1.0);
  look.lerp(lookWanted, k);
  camera.lookAt(look);
  dust.points.position.set(camera.position.x, camera.position.y - 10, camera.position.z);
  placeSun();
  sky.uniforms.uTime.value = t;
  grade.uniforms.uTime.value = t;
  moons.phobos.rotation.y += dt * 0.01;
  dust.update(dt, t);

  composer.render();
  if (rover && ++frames === 30) window.__marsReady = true;
});
