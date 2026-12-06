import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { groundHeight, CAMERA_XZ } from './terrain.js';

const perlin = new ImprovedNoise();

function rockGeometry(seed, detail = 3) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let d = 1 + perlin.noise(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6) * 0.45
              + perlin.noise(v.x * 4 + seed, v.y * 4, v.z * 4) * 0.12;
    // caras planas talladas por el viento
    if (v.y < -0.25) d *= 0.75;
    v.multiplyScalar(d);
    v.y *= 0.7;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Contorno horizontal real de una geometría de roca: radio máximo por sector angular
// (solo vértices por encima del suelo, y > 0 local).
export const SECTORS = 24;
function sectorRadii(geo) {
  const p = geo.attributes.position, out = new Float32Array(SECTORS);
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) continue;
    const x = p.getX(i), z = p.getZ(i);
    const k = Math.floor(((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * SECTORS) % SECTORS;
    out[k] = Math.max(out[k], Math.hypot(x, z));
  }
  // suavizado leve y relleno de sectores vacíos
  return out.map((v, k) => Math.max(v, (out[(k + 1) % SECTORS] + out[(k + SECTORS - 1) % SECTORS]) * 0.45));
}

// Radio de la roca (en metros) en la dirección mundial (dx, dz) desde su centro.
export function rockRadiusToward(c, dx, dz) {
  // a coordenadas locales: deshacer el giro en Y y la escala
  const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
  const lx = (dx * cs - dz * sn) / c.sx, lz = (dx * sn + dz * cs) / c.sz;
  const a = (Math.atan2(lz, lx) + Math.PI * 2) % (Math.PI * 2);
  const f = a / (Math.PI * 2) * SECTORS, k0 = Math.floor(f) % SECTORS, k1 = (k0 + 1) % SECTORS, t = f - Math.floor(f);
  const rho = c.sectors[k0] * (1 - t) + c.sectors[k1] * t;
  const ux = Math.cos(a) * c.sx, uz = Math.sin(a) * c.sz;
  return rho * Math.hypot(ux, uz);
}

let rnd = 1234567;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

// Devuelve { group, colliders }. Cada collider es un domo: centro (x,z), radio r,
// altura de la cima "top" (mundo) sobre la base "base" (suelo bajo la roca).
export function createRocks() {
  const group = new THREE.Group();
  const colliders = [];
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a4430, roughness: 0.85, metalness: 0.05, flatShading: true });
  const kinds = [
    { geo: rockGeometry(1.1), count: 28, min: 1.5, max: 4.5, r: 160, near: 30 },
    { geo: rockGeometry(7.3), count: 110, min: 0.4, max: 1.3, r: 110, near: 12 },
    { geo: rockGeometry(3.9, 2), count: 500, min: 0.08, max: 0.35, r: 55, near: 5 },
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), e = new THREE.Euler();
  for (const k of kinds) {
    k.geo.computeBoundingBox();
    const bb = k.geo.boundingBox;
    const sectors = sectorRadii(k.geo);
    const meanR = sectors.reduce((a, b) => a + b, 0) / SECTORS;
    const mesh = new THREE.InstancedMesh(k.geo, mat, k.count);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (let i = 0; i < k.count; i++) {
      // repartidas delante de la cámara (z hacia -), con más densidad cerca
      const a = (rand() - 0.5) * Math.PI * 0.95;
      const r = k.near + Math.pow(rand(), 1.4) * k.r;
      const x = CAMERA_XZ.x + Math.sin(a) * r, z = CAMERA_XZ.z - Math.cos(a) * r;
      const sc = k.min + rand() * (k.max - k.min);
      s.set(sc * (0.8 + rand() * 0.6), sc * (0.6 + rand() * 0.5), sc * (0.8 + rand() * 0.6));
      const base = groundHeight(x, z);
      t.set(x, base - sc * 0.25, z);
      q.setFromEuler(e.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4));
      colliders.push({
        x, z, base,
        yaw: e.y, sx: s.x, sz: s.z, sectors,
        r: meanR * (s.x + s.z) / 2,                       // radio medio (para el domo que se trepa)
        rMax: Math.max(...sectors) * Math.max(s.x, s.z),   // radio máximo (para filtrar cercanía)
        top: t.y + bb.max.y * s.y,
      });
      mesh.setMatrixAt(i, m.compose(t, q, s));
    }
    group.add(mesh);
  }
  return { group, colliders };
}
