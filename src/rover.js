import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { groundHeight, TERRAIN_SIZE } from './terrain.js';
import { rockRadiusToward } from './rocks.js';

// Medidas reales de Perseverance (NASA): 3.0 m de largo, 2.7 m de ancho, 2.2 m de alto.
const REAL_LENGTH = 3.0;
const MODEL_URL = '/models/perseverance.glb';

// Piezas que son cámaras (por nombre en el GLB). Las tapas y el cableado no cuentan.
const CAMERA_LABELS = {
  Mastcam_Z_cams: 'Mastcam-Z (par estéreo con zoom, en el mástil)',
  NavCams: 'Navcams (navegación, en el mástil)',
  lens: 'SuperCam (lente del telescopio/RMI, en el mástil)',
  hazcams_front: 'Hazcams delanteras (evitar obstáculos)',
  hazcams_rear: 'Hazcams traseras (evitar obstáculos)',
  WATSON: 'WATSON (cámara de primer plano en la torreta del brazo)',
  Up_Look_Camera: 'Cámara EDL que mira hacia arriba',
  Down_Look_Camera: 'Cámara EDL que mira hacia abajo',
};
const isCameraName = (n) => n in CAMERA_LABELS || (/cam|camera|watson/i.test(n) && !/cover|wiring|bracket|mount/i.test(n));

function loadGLB(url) {
  const draco = new DRACOLoader().setDecoderPath('/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  return new Promise((res, rej) => loader.load(url, res, undefined, rej));
}

function treadTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(6, 0, 52, 128);
  // grousers en forma de chevron, como las ruedas de Perseverance
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 5;
  for (let y = -16; y < 144; y += 16) {
    g.beginPath(); g.moveTo(6, y + 8); g.quadraticCurveTo(32, y - 4, 58, y + 8); g.stroke();
  }
  // bordes difuminados
  const fade = g.createLinearGradient(0, 0, 64, 0);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(0.15, 'rgba(0,0,0,0)');
  fade.addColorStop(0.85, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = fade; g.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Huellas: quads instanciados en un búfer circular, apoyados e inclinados según la malla.
function createTracks(max = 6000) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2e1208, roughness: 1, alphaMap: treadTexture(), transparent: true, opacity: 0.85,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, max);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  let n = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), basis = new THREE.Matrix4();
  function stamp(x, z, yaw, width, length) {
    const e = 0.25;
    const hx = groundHeight(x + e, z) - groundHeight(x - e, z);
    const hz = groundHeight(x, z + e) - groundHeight(x, z - e);
    up.set(-hx, 2 * e, -hz).normalize();
    fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    side.crossVectors(up, fwd).normalize();
    fwd.crossVectors(side, up).normalize();
    q.setFromRotationMatrix(basis.makeBasis(side, up, fwd));
    p.set(x, groundHeight(x, z) + 0.015, z);
    s.set(width, 1, length);
    mesh.setMatrixAt(n % max, m.compose(p, q, s));
    n++;
    mesh.count = Math.min(n, max);
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, stamp, get total() { return n; } };
}

export async function createRover({ x, z, yaw, colliders = [] }) {
  const gltf = await loadGLB(MODEL_URL);
  const model = gltf.scene;

  // El GLB viene con el mástil plegado. Sus animaciones son un ciclo de 20 s en el que el mástil
  // se levanta (2.5–12.5 s) y vuelve a plegarse: se congelan las del mástil y tapas en t = 7.5 s.
  // Las del brazo no se reproducen (queda plegado para manejar).
  const MAST_CLIPS = /^(CylinderAction|bottomAction|topAction|Cylinder\.002Action|Empty\.001Action|e_covers_rear|haz_cov_)/;
  const mastClips = gltf.animations.filter((c) => MAST_CLIPS.test(c.name));
  if (mastClips.length) {
    const mixer = new THREE.AnimationMixer(model);
    for (const clip of mastClips) {
      const a = mixer.clipAction(clip);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true; // los clips cortos (tapas) se quedan en su último cuadro
      a.play();
    }
    mixer.setTime(7.5);
  }

  // Cámaras del rover → consola (se usarán más adelante).
  const cameras = [];
  model.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    if (isCameraName(o.name)) cameras.push(o);
  });
  console.log(`📷 Perseverance: ${cameras.length} piezas que son cámaras:`);
  for (const c of cameras) console.log(`   • ${c.name} — ${CAMERA_LABELS[c.name] ?? 'cámara'}`);

  // Orientación nativa: eje largo de la carrocería; el RTG marca la parte trasera.
  model.updateMatrixWorld(true);
  const boxOf = (name) => new THREE.Box3().setFromObject(model.getObjectByName(name));
  const body = boxOf('Body'), bodySize = body.getSize(new THREE.Vector3()), bodyC = body.getCenter(new THREE.Vector3());
  const rtgC = boxOf('rtg').getCenter(new THREE.Vector3());
  const nativeFwd = bodySize.x > bodySize.z
    ? new THREE.Vector3(Math.sign(bodyC.x - rtgC.x), 0, 0)
    : new THREE.Vector3(0, 0, Math.sign(bodyC.z - rtgC.z));
  model.rotation.y = -Math.atan2(nativeFwd.x, nativeFwd.z); // alinea el frente con +Z
  model.updateMatrixWorld(true);

  // Escala real: el largo (eje Z tras alinear) = 3.0 m. Se mide sobre la carrocería+ruedas, sin el brazo.
  const bodyBox = new THREE.Box3();
  for (const n of ['Body', 'Wheels_objs', 'suspension', 'rtg']) {
    const o = model.getObjectByName(n);
    if (o) bodyBox.expandByObject(o);
  }
  const rawSize = bodyBox.getSize(new THREE.Vector3());
  const scale = REAL_LENGTH / rawSize.z;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const full = new THREE.Box3().setFromObject(model);
  const wheels = new THREE.Box3().setFromObject(model.getObjectByName('Wheels_objs') ?? model);
  const c = wheels.getCenter(new THREE.Vector3());
  model.position.set(-c.x, -full.min.y, -c.z); // centrado en las ruedas, apoyado en y=0
  const size = full.getSize(new THREE.Vector3());
  const wSize = wheels.getSize(new THREE.Vector3());
  console.log(`Perseverance a escala real: ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} m (ancho × alto × largo)`);


  const root = new THREE.Group();
  root.add(model);
  const wheelList = splitWheels(model, root);
  console.log(`Ruedas separadas: ${wheelList.length} (radio ≈ ${(wheelList.reduce((a, w) => a + w.r, 0) / wheelList.length).toFixed(3)} m)`);

  // Geometría de contacto medida sobre las ruedas reales.
  const wheelWidth = 0.4;
  const trackHalf = wheelList.reduce((a, w) => a + Math.abs(w.x), 0) / wheelList.length;
  const rearZ = Math.min(...wheelList.map((w) => w.z));
  const frontZ = Math.max(...wheelList.map((w) => w.z));
  const tracks = createTracks();

  // ---- Conducción ----
  const keys = new Set();
  const map = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
  addEventListener('keydown', (e) => { if (map[e.code]) { keys.add(map[e.code]); e.preventDefault(); } });
  addEventListener('keyup', (e) => keys.delete(map[e.code]));
  addEventListener('blur', () => keys.clear());

  const state = { x, z, yaw, speed: 0, blocked: false, lift: 0 };
  const MAX_SPEED = 3.0;      // m/s (el real va a ~0.04 m/s; acelerado para que sea manejable)
  const TURN_RATE = 0.9;      // rad/s
  const lastStamp = [null, null];
  const limit = TERRAIN_SIZE / 2 - 30;
  const physics = createRockPhysics(colliders, wheelList, { trackHalf, rearZ, frontZ });

  const fwd = new THREE.Vector3(), left = new THREE.Vector3(), up = new THREE.Vector3();
  const basis = new THREE.Matrix4(), targetQ = new THREE.Quaternion();
  const pF = new THREE.Vector3(), pB = new THREE.Vector3(), pL = new THREE.Vector3(), pR = new THREE.Vector3();

  // Postura: cada rueda se apoya en lo más alto entre el suelo y la roca que pisa (rocker-bogie).
  function placeOnGround(dt, snap = false) {
    const hs = physics.wheelHeights(state.x, state.z, state.yaw);
    pF.set(0, 0, 0); pB.set(0, 0, 0); pL.set(0, 0, 0); pR.set(0, 0, 0);
    let nF = 0, nB = 0, nL = 0, nR = 0, ySum = 0;
    state.lift = 0;
    wheelList.forEach((w, i) => {
      const p = hs[i];
      ySum += p.y;
      state.lift = Math.max(state.lift, p.y - groundHeight(p.x, p.z)); // cuánto sube una rueda sobre roca
      if (w.z > 0.3) { pF.add(p); nF++; } else if (w.z < -0.3) { pB.add(p); nB++; }
      if (w.x > 0) { pL.add(p); nL++; } else { pR.add(p); nR++; }
    });
    pF.divideScalar(nF); pB.divideScalar(nB); pL.divideScalar(nL); pR.divideScalar(nR);
    fwd.subVectors(pF, pB).normalize();
    left.subVectors(pL, pR).normalize();
    up.crossVectors(fwd, left).normalize();
    left.crossVectors(up, fwd).normalize();
    targetQ.setFromRotationMatrix(basis.makeBasis(left, up, fwd));
    const y = ySum / wheelList.length;
    const k = snap ? 1 : 1 - Math.exp(-dt * 12);
    root.quaternion.slerp(targetQ, k);
    root.position.set(state.x, snap ? y : THREE.MathUtils.lerp(root.position.y, y, k), state.z);
  }

  function update(dt) {
    const throttle = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0);
    const steer = (keys.has('l') ? 1 : 0) - (keys.has('r') ? 1 : 0);
    const target = throttle * MAX_SPEED * (throttle < 0 ? 0.6 : 1);
    state.speed = THREE.MathUtils.damp(state.speed, target, throttle ? 2.5 : 4, dt);
    if (Math.abs(state.speed) < 0.01 && !throttle) state.speed = 0;

    const dir = state.speed < -0.05 ? -1 : 1;
    const nyaw = state.yaw + steer * TURN_RATE * dt * dir;
    const nx = THREE.MathUtils.clamp(state.x + Math.sin(nyaw) * state.speed * dt, -limit, limit);
    const nz = THREE.MathUtils.clamp(state.z + Math.cos(nyaw) * state.speed * dt, -limit, limit);

    const ox = state.x, oz = state.z, oyaw = state.yaw;
    // 1) avanzar + girar; 2) si choca, solo girar en el sitio; 3) si tampoco, quedarse quieto.
    state.blocked = false;
    if (physics.canMove(ox, oz, oyaw, nx, nz, nyaw)) {
      state.x = nx; state.z = nz; state.yaw = nyaw;
    } else {
      state.blocked = Math.abs(state.speed) > 0.05;
      state.speed = 0;
      if (physics.canMove(ox, oz, oyaw, ox, oz, nyaw)) state.yaw = nyaw;
    }
    placeOnGround(dt);
    spinWheels(ox, oz, oyaw);

    // huellas de las ruedas izquierda y derecha (las traseras pisan sobre las delanteras)
    const moved = Math.hypot(state.x - ox, state.z - oz) > 1e-4 || state.yaw !== oyaw;
    if (moved) {
      for (let i = 0; i < 2; i++) {
        const across = i === 0 ? trackHalf : -trackHalf;
        const along = state.speed >= 0 ? rearZ : frontZ;
        const px = state.x + Math.sin(state.yaw) * along + Math.cos(state.yaw) * across;
        const pz = state.z + Math.cos(state.yaw) * along - Math.sin(state.yaw) * across;
        const l = lastStamp[i];
        if (!l || Math.hypot(px - l.x, pz - l.z) >= 0.3) {
          // no se marca huella sobre una roca
          if (physics.onRock(px, pz) < 0.02) tracks.stamp(px, pz, state.yaw, wheelWidth, 0.36);
          lastStamp[i] = { x: px, z: pz };
        }
      }
    }
  }

  // Cada rueda gira según lo que avanzó su propio punto de contacto (también al girar en el sitio).
  let wheelTurns = 0;
  function spinWheels(ox, oz, oyaw) {
    const fx = Math.sin(state.yaw), fz = Math.cos(state.yaw);
    for (const w of wheelList) {
      const before = wheelXZ(ox, oz, oyaw, w), after = wheelXZ(state.x, state.z, state.yaw, w);
      const d = (after.x - before.x) * fx + (after.z - before.z) * fz;
      w.pivot.rotation.x += d / w.r;
      wheelTurns += Math.abs(d / w.r);
    }
  }

  placeOnGround(0, true);
  window.__rover = {
    get state() { return { ...state, tracks: tracks.total, wheelTurns }; },
    cameras: cameras.map((c) => c.name),
    root,
    colliders,
    trackHalf,
    rockRadiusToward,
    // depuración / npm run check: mover el rover a un punto
    teleport(nx, nz, nyaw) {
      Object.assign(state, { x: nx, z: nz, yaw: nyaw, speed: 0 });
      lastStamp[0] = lastStamp[1] = null;
      placeOnGround(0, true);
    },
  };
  return { root, tracks: tracks.mesh, update, state, cameras, size };
}

function wheelXZ(x, z, yaw, w) {
  return {
    x: x + Math.sin(yaw) * w.z + Math.cos(yaw) * w.x,
    z: z + Math.cos(yaw) * w.z - Math.sin(yaw) * w.x,
  };
}

// ---------- Ruedas: separar Wheels_objs (una sola malla con las 6) en 6 ruedas que giran ----------
function splitWheels(model, root) {
  const src = model.getObjectByName('Wheels_objs');
  root.updateMatrixWorld(true);
  const meshes = [];
  src.traverse((o) => { if (o.isMesh) meshes.push(o); });

  // geometrías en el espacio del rover (root), no indexadas, con centroides por triángulo
  const parts = meshes.map((m) => {
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
    const p = g.attributes.position, tris = p.count / 3, cent = new Float32Array(tris * 2);
    for (let t = 0; t < tris; t++) {
      cent[t * 2] = (p.getX(t * 3) + p.getX(t * 3 + 1) + p.getX(t * 3 + 2)) / 3;
      cent[t * 2 + 1] = (p.getZ(t * 3) + p.getZ(t * 3 + 1) + p.getZ(t * 3 + 2)) / 3;
    }
    return { m, g, tris, cent, label: new Uint8Array(tris) };
  });

  // k-means (k=6) en el plano XZ, empezando en las esquinas y el centro de cada lado
  const box = new THREE.Box3().setFromObject(src);
  const hx = (box.max.x - box.min.x) / 2, hz = (box.max.z - box.min.z) / 2;
  const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
  const centers = [];
  for (const sx of [1, -1]) for (const k of [-1, 0, 1]) centers.push([cx + sx * hx * 0.8, cz + k * hz * 0.8]);
  for (let it = 0; it < 12; it++) {
    const acc = centers.map(() => [0, 0, 0]);
    for (const pt of parts) for (let t = 0; t < pt.tris; t++) {
      const x = pt.cent[t * 2], z = pt.cent[t * 2 + 1];
      let best = 0, bd = Infinity;
      centers.forEach((c, i) => { const d = (c[0] - x) ** 2 + (c[1] - z) ** 2; if (d < bd) { bd = d; best = i; } });
      pt.label[t] = best;
      acc[best][0] += x; acc[best][1] += z; acc[best][2]++;
    }
    acc.forEach((a, i) => { if (a[2]) centers[i] = [a[0] / a[2], a[1] / a[2]]; });
  }

  const wheels = [];
  for (let k = 0; k < 6; k++) {
    const pieces = [];
    const bb = new THREE.Box3();
    for (const pt of parts) {
      const idx = [];
      for (let t = 0; t < pt.tris; t++) if (pt.label[t] === k) idx.push(t);
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(pt.g.attributes)) {
        const n = attr.itemSize, arr = new attr.array.constructor(idx.length * 3 * n);
        idx.forEach((t, j) => {
          for (let v = 0; v < 3; v++) for (let c = 0; c < n; c++) arr[(j * 3 + v) * n + c] = attr.getComponent(t * 3 + v, c);
        });
        g.setAttribute(name, new THREE.BufferAttribute(arr, n, attr.normalized));
      }
      g.computeBoundingBox();
      bb.union(g.boundingBox);
      pieces.push({ g, material: pt.m.material });
    }
    if (!pieces.length) continue;
    const center = bb.getCenter(new THREE.Vector3());
    const size = bb.getSize(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.position.copy(center);
    for (const pc of pieces) {
      pc.g.translate(-center.x, -center.y, -center.z);
      const mesh = new THREE.Mesh(pc.g, pc.material);
      mesh.castShadow = mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    root.add(pivot);
    wheels.push({ pivot, x: center.x, z: center.z, r: Math.max(size.y, size.z) / 2 });
  }
  src.visible = false;
  return wheels;
}

// ---------- Rocas: trepar las bajas, chocar con las altas ----------
const MAX_CLIMB = 0.45;   // m: una rueda de 52.5 cm sube rocas de hasta ~0.45 m
const BODY_CLEARANCE = 0.6; // m: altura libre bajo el chasis

function createRockPhysics(colliders, wheels, { trackHalf, rearZ, frontZ }) {
  const R = wheels.reduce((a, w) => a + w.r, 0) / wheels.length;
  let near = [], nearAt = { x: Infinity, z: Infinity };
  function refresh(x, z) {
    if (Math.hypot(x - nearAt.x, z - nearAt.z) < 2) return;
    nearAt = { x, z };
    near = colliders.filter((c) => Math.hypot(c.x - x, c.z - z) < (c.rMax ?? c.r) + 8);
  }

  // altura de la superficie (suelo o roca) bajo un punto; el domo se ensancha con el radio de la rueda
  // para que la rueda "suba" la roca en vez de saltar al borde.
  function surface(x, z) {
    const g = groundHeight(x, z);
    let h = g;
    for (const c of near) {
      // solo las rocas trepables elevan la rueda; las altas son paredes (ver penetration)
      if (c.top - c.base > MAX_CLIMB) continue;
      const H = c.top - g;
      if (H <= 0) continue;
      const re = c.r + R * 0.8, d = Math.hypot(x - c.x, z - c.z);
      if (d < re) h = Math.max(h, g + H * Math.sqrt(1 - (d / re) ** 2));
    }
    return h;
  }

  // Penetración en obstáculos no trepables: rocas más altas que MAX_CLIMB contra la huella del
  // rover (rectángulo), y rocas más altas que la altura libre contra el chasis.
  function penetration(x, z, yaw) {
    refresh(x, z);
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const halfW = trackHalf + 0.2, zMin = rearZ - R, zMax = frontZ + R;
    let pen = 0;
    for (const k of near) {
      const H = k.top - k.base;
      if (H <= MAX_CLIMB) continue;
      const dx = k.x - x, dz = k.z - z;
      const along = dx * s + dz * c, across = dx * c - dz * s;
      const qa = THREE.MathUtils.clamp(along, zMin, zMax), qc = THREE.MathUtils.clamp(across, -halfW, halfW);
      // una roca entre las ruedas y por debajo del chasis no bloquea
      if (H <= BODY_CLEARANCE && Math.abs(across) < trackHalf - R && along > zMin && along < zMax) continue;
      const inside = along >= zMin && along <= zMax && Math.abs(across) <= halfW;
      if (inside) { pen += k.r * 2; continue; }
      // del centro de la roca al punto más cercano del rover, en coordenadas de mundo
      const da = qa - along, dc = qc - across;
      const wx = da * s + dc * c, wz = da * c - dc * s;
      const d = Math.hypot(wx, wz);
      const rDir = k.sectors ? rockRadiusToward(k, wx, wz) : k.r; // contorno real en esa dirección
      if (d < rDir) pen += rDir - d;
    }
    return pen;
  }

  return {
    canMove(ox, oz, oyaw, nx, nz, nyaw) {
      const p1 = penetration(nx, nz, nyaw);
      if (p1 <= 1e-6) return true;
      // si ya estaba encajado, se permite cualquier movimiento que no empeore (para poder salir)
      return p1 < penetration(ox, oz, oyaw) - 1e-4;
    },
    wheelHeights(x, z, yaw) {
      refresh(x, z);
      return wheels.map((w) => {
        const p = wheelXZ(x, z, yaw, w);
        return new THREE.Vector3(p.x, surface(p.x, p.z), p.z);
      });
    },
    onRock(x, z) {
      refresh(x, z);
      return surface(x, z) - groundHeight(x, z);
    },
  };
}
