import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const perlin = new ImprovedNoise();

function moonGeometry(seed, stretch) {
  const g = new THREE.IcosahedronGeometry(1, 5);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let d = 1 + perlin.noise(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3) * 0.22;
    // cráteres
    const c = perlin.noise(v.x * 5 + seed, v.y * 5, v.z * 5);
    d -= Math.max(0, c - 0.25) * 0.5;
    v.multiplyScalar(d).multiply(stretch);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Fobos (grande, irregular, con forma de papa) y Deimos (pequeño y lejano).
export function createMoons() {
  // Vistas a través del polvo: pálidas, algo translúcidas, con relieve suave de la luz del cielo.
  const mat = new THREE.MeshStandardMaterial({
    color: 0x8a7868, roughness: 1, fog: false,
    emissive: 0xd8b494, emissiveIntensity: 0.55,
    transparent: true, opacity: 0.82, depthWrite: false,
  });
  const phobos = new THREE.Mesh(moonGeometry(2.2, new THREE.Vector3(1.35, 1.0, 1.1)), mat);
  phobos.scale.setScalar(14);
  phobos.position.set(300, 300, -760);
  phobos.rotation.set(0.4, 1.2, 0.3);

  const deimos = new THREE.Mesh(moonGeometry(9.1, new THREE.Vector3(1.2, 0.9, 1.0)), mat);
  deimos.scale.setScalar(5);
  deimos.position.set(80, 330, -780);

  const group = new THREE.Group();
  group.add(phobos, deimos);
  return { group, phobos, deimos };
}
