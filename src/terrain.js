import * as THREE from 'three';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';

const perlin = new ImprovedNoise();
const n2 = (x, z, s = 0) => perlin.noise(x, s, z);

function fbm(x, z, oct = 4) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * n2(x * f, z * f, 3.7 * i); f *= 2.03; a *= 0.5; }
  return v;
}

// Punto de cámara: cresta con un campo de dunas marcado delante (hallado muestreando heightAt).
export const CAMERA_XZ = { x: -25, z: 150 };

// Dunas transversales: crestas afiladas (ridged), orientadas por el viento, con deformación por ruido.
export function heightAt(x, z) {
  const wx = x + fbm(x * 0.004, z * 0.004) * 60;
  const wz = z + fbm(x * 0.004 + 40, z * 0.004) * 60;
  // dirección del viento ~ 25°
  const u = wx * 0.906 + wz * 0.423;
  const v = -wx * 0.423 + wz * 0.906;

  const ridge = 1 - Math.abs(n2(u * 0.012, v * 0.0035, 1.3));
  const dunes = Math.pow(ridge, 2.2) * 26;
  const swell = fbm(x * 0.003, z * 0.003) * 9;
  const small = (1 - Math.abs(n2(u * 0.05, v * 0.02, 8.1))) * 1.2;
  // valle plano alrededor de la cámara para encuadrar
  return dunes + swell + small - 4;
}

export const TERRAIN_SIZE = 1400;
const SEG = 360;
const CELL = TERRAIN_SIZE / SEG;
const HALF = TERRAIN_SIZE / 2;

// Altura exacta de la malla (misma triangulación que PlaneGeometry), para que el rover
// y las huellas se apoyen en lo que se ve y no en la función continua.
export function groundHeight(x, z) {
  const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const x0 = ix * CELL - HALF, z0 = iz * CELL - HALF;
  const ha = heightAt(x0, z0), hb = heightAt(x0, z0 + CELL);
  const hc = heightAt(x0 + CELL, z0 + CELL), hd = heightAt(x0 + CELL, z0);
  if (fx + fz <= 1) return ha + (hd - ha) * fx + (hb - ha) * fz;
  return hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fz);
}

export function createTerrain() {
  const size = TERRAIN_SIZE, seg = SEG;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();

  // Color por vértice: óxidos; crestas y pendientes suaves más claras, hondonadas más oscuras.
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(0x7c3a1d), mid = new THREE.Color(0xb0602f), high = new THREE.Color(0xd4935c);
  const rock = new THREE.Color(0x5a3324);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const t = THREE.MathUtils.clamp((y + 6) / 30, 0, 1);
    c.copy(low).lerp(mid, THREE.MathUtils.smoothstep(t, 0, 0.5)).lerp(high, THREE.MathUtils.smoothstep(t, 0.55, 1));
    const slope = 1 - nrm.getY(i);
    c.lerp(rock, THREE.MathUtils.clamp(slope * 1.6, 0, 0.35));
    const speck = n2(x * 0.3, z * 0.3, 11) * 0.06;
    colors.set([c.r + speck, c.g + speck * 0.7, c.b + speck * 0.5], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  // Ondulaciones finas de arena (ripples) perturbando la normal en el shader.
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float k = (vWPos.x * 0.906 + vWPos.z * 0.423) * 2.4 + sin(vWPos.z * 0.35 + vWPos.x * 0.12) * 1.5;
          float fade = 1.0 - smoothstep(20.0, 140.0, length(vWPos.xz - cameraPosition.xz));
          vec3 rip = vec3(cos(k) * 0.9063, 0.0, cos(k) * 0.4226) * 0.22 * fade;
          normal = normalize(normal + (viewMatrix * vec4(rip, 0.0)).xyz);
        }`
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}
