import * as THREE from 'three';

// Cielo marciano: caramelo/butterscotch polvoriento, más oscuro arriba,
// con el halo azulado característico alrededor del sol al atardecer.
export function createSky(sunDir) {
  const uniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; } return v; }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);

        // valores en espacio lineal
        vec3 horizon = vec3(0.60, 0.26, 0.085);  // caramelo
        vec3 mid     = vec3(0.36, 0.13, 0.045);  // butterscotch tostado
        vec3 zenith  = vec3(0.10, 0.035, 0.018); // marrón polvoriento
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zenith, smoothstep(0.2, 0.95, h));

        // Sol: disco + halo azulado (dispersión de Mie del polvo marciano) + resplandor cálido amplio
        float cs = max(dot(d, uSunDir), 0.0);
        float disc = smoothstep(0.99955, 0.99975, cs);
        float blueHalo = pow(cs, 140.0);
        float warmGlow = pow(cs, 6.0);
        col += vec3(1.0, 0.42, 0.12) * warmGlow * 0.55;
        col = mix(col, vec3(0.32, 0.45, 0.6), blueHalo * 0.6);
        col += vec3(1.0, 0.92, 0.8) * disc * 8.0;

        // Bandas de polvo en suspensión cerca del horizonte
        // atan(d.x, -d.z): la discontinuidad queda detrás de la cámara (vista hacia -z)
        float az = atan(d.x, -d.z);
        vec2 uv = vec2(az * 3.0, d.y * 18.0);
        float dust = fbm(uv + vec2(uTime * 0.01, 0.0));
        float band = exp(-abs(h - 0.05) * 10.0);
        col = mix(col, vec3(0.66, 0.30, 0.11), dust * band * 0.55);
        // velos de polvo altos
        float veil = fbm(vec2(az * 1.2, d.y * 4.0) + uTime * 0.004);
        col *= mix(0.85, 1.1, veil);

        // Bajo el horizonte: neblina densa
        col = mix(col, horizon * 0.92, smoothstep(0.0, -0.15, d.y));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.scale.setScalar(1500);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}
