import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createTerrain, heightAt, CAMERA_XZ } from './terrain.js';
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
Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 1, far: 900 });
scene.add(sun, sun.target);

// Luz ambiente cálida: el cielo polvoriento rellena las sombras de tono caramelo.
// (moderada, para que las sombras del sol se lean)
scene.add(new THREE.HemisphereLight(0xe8a66a, 0x5a2a16, 0.7));

// ---------- Mundo ----------
scene.add(createTerrain());
scene.add(createRocks());
const moons = createMoons();
scene.add(moons.group);
// ---------- Cámara (sobre una cresta) ----------
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 4000);
const groundY = heightAt(CAMERA_XZ.x, CAMERA_XZ.z);
const camBase = new THREE.Vector3(CAMERA_XZ.x, groundY + 3, CAMERA_XZ.z);
camera.position.copy(camBase);
const target = new THREE.Vector3(CAMERA_XZ.x - 25, groundY - 2, CAMERA_XZ.z - 160);

const dust = createDust(camBase);
scene.add(dust.points);
camera.lookAt(target);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.53;
let userMoved = false;
controls.addEventListener('start', () => (userMoved = true));

// Sol: posición y caja de sombras siguen a la cámara.
function placeSun() {
  const center = new THREE.Vector3(camera.position.x, 0, camera.position.z - 90);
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
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();

  if (!userMoved) {
    // deriva cinematográfica lenta
    camera.position.set(camBase.x + Math.sin(t * 0.05) * 6, camBase.y + Math.sin(t * 0.08) * 0.6, camBase.z);
  }
  controls.update();
  placeSun();
  sky.uniforms.uTime.value = t;
  grade.uniforms.uTime.value = t;
  moons.phobos.rotation.y += dt * 0.01;
  dust.update(dt, t);

  composer.render();
  if (++frames === 30) window.__marsReady = true;
});
