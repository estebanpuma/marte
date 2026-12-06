import * as THREE from 'three';

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Polvo en suspensión arrastrado por el viento.
export function createDust(center, count = 2500) {
  const box = new THREE.Vector3(220, 40, 220); // caja centrada en la cámara
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * box.x;
    pos[i * 3 + 1] = Math.random() * box.y;
    pos[i * 3 + 2] = (Math.random() - 0.5) * box.z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: softDot(), color: 0xe8b07a, size: 0.9, transparent: true, opacity: 0.45,
    depthWrite: false, sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.position.set(center.x, center.y - 10, center.z);

  const wind = new THREE.Vector3(2.2, 0.15, 0.9);
  function update(dt, t) {
    const a = geo.attributes.position.array;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      a[j] += (wind.x + Math.sin(t * 0.7 + i) * 0.6) * dt;
      a[j + 1] += (wind.y + Math.sin(t * 1.3 + i * 0.37) * 0.3) * dt;
      a[j + 2] += wind.z * dt;
      if (a[j] > box.x / 2) a[j] -= box.x;
      if (a[j + 1] > box.y) a[j + 1] = 0;
      if (a[j + 2] > box.z / 2) a[j + 2] -= box.z;
    }
    geo.attributes.position.needsUpdate = true;
  }
  return { points, update };
}
