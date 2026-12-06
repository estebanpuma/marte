import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { heightAt, CAMERA_XZ } from './terrain.js';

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

let rnd = 1234567;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);

export function createRocks() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a4430, roughness: 0.85, metalness: 0.05, flatShading: true });
  const kinds = [
    { geo: rockGeometry(1.1), count: 28, min: 1.5, max: 4.5, r: 160, near: 30 },
    { geo: rockGeometry(7.3), count: 110, min: 0.4, max: 1.3, r: 110, near: 12 },
    { geo: rockGeometry(3.9, 2), count: 500, min: 0.08, max: 0.35, r: 55, near: 5 },
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), e = new THREE.Euler();
  for (const k of kinds) {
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
      t.set(x, heightAt(x, z) - sc * 0.25, z);
      q.setFromEuler(e.set(rand() * 0.4, rand() * Math.PI * 2, rand() * 0.4));
      mesh.setMatrixAt(i, m.compose(t, q, s));
    }
    group.add(mesh);
  }
  return group;
}
