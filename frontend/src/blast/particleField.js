import * as THREE from "three";

// 연기·불티·먼지를 그리는 점 스프라이트 묶음. 한 번 만든 버퍼를 계속 쓰고, 다 찬 상태에서 새 입자는 버린다.
// 크기(size)는 월드 단위(m)이고 셰이더가 화면 거리로 나눠 픽셀 크기로 바꾼다.
const VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(-mv.z, 0.5);
  vColor = aColor;
  vAlpha = aAlpha;
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float shade = 1.05 - c.y * 0.5;
  gl_FragColor = vec4(vColor * shade, vAlpha * (1.0 - smoothstep(0.35, 1.0, d)));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createPointMaterial({ additive = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 600 } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

export function createPointGeometry(max) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name, size) => {
    const buffer = new THREE.BufferAttribute(new Float32Array(max * size), size);
    buffer.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, buffer);
    return buffer.array;
  };
  return {
    geometry,
    position: attribute("position", 3),
    color: attribute("aColor", 3),
    size: attribute("aSize", 1),
    alpha: attribute("aAlpha", 1),
    flush(count) {
      geometry.setDrawRange(0, count);
      for (const name of ["position", "aColor", "aSize", "aAlpha"]) geometry.attributes[name].needsUpdate = true;
    },
  };
}

export class ParticleField {
  constructor(max, { additive = false } = {}) {
    this.max = max;
    this.count = 0;
    this.buffers = createPointGeometry(max);
    this.material = createPointMaterial({ additive });
    this.points = new THREE.Points(this.buffers.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    this.velocity = new Float32Array(max * 3);
    // age, life, grow, drag, buoyancy, peak alpha
    this.state = new Float32Array(max * 6);
  }

  spawn({ x, y, z, vx = 0, vy = 0, vz = 0, size, grow = 0, life, color, alpha = 1, drag = 0.6, buoyancy = 0 }) {
    if (this.count >= this.max) return;
    const i = this.count;
    this.count += 1;
    const { position, color: colors, size: sizes, alpha: alphas } = this.buffers;
    position.set([x, y, z], i * 3);
    this.velocity.set([vx, vy, vz], i * 3);
    colors.set([color.r, color.g, color.b], i * 3);
    sizes[i] = size;
    alphas[i] = 0;
    this.state.set([0, life, grow, drag, buoyancy, alpha], i * 6);
  }

  // 마지막 입자를 빈자리로 옮겨 배열을 촘촘하게 유지한다.
  remove(i) {
    const last = this.count - 1;
    if (i !== last) {
      const { position, color, size, alpha } = this.buffers;
      position.copyWithin(i * 3, last * 3, last * 3 + 3);
      color.copyWithin(i * 3, last * 3, last * 3 + 3);
      this.velocity.copyWithin(i * 3, last * 3, last * 3 + 3);
      this.state.copyWithin(i * 6, last * 6, last * 6 + 6);
      size[i] = size[last];
      alpha[i] = alpha[last];
    }
    this.count = last;
  }

  update(dt) {
    const { position, size, alpha } = this.buffers;
    const { velocity, state } = this;
    let i = 0;
    while (i < this.count) {
      const s = i * 6;
      state[s] += dt;
      const age = state[s];
      const life = state[s + 1];
      if (age >= life) {
        this.remove(i);
        continue;
      }
      const damping = Math.exp(-state[s + 3] * dt);
      const v = i * 3;
      velocity[v] *= damping;
      velocity[v + 1] = velocity[v + 1] * damping + state[s + 4] * dt;
      velocity[v + 2] *= damping;
      position[v] += velocity[v] * dt;
      position[v + 1] += velocity[v + 1] * dt;
      position[v + 2] += velocity[v + 2] * dt;
      size[i] += state[s + 2] * dt;
      const u = age / life;
      const fade = u < 0.08 ? u / 0.08 : u > 0.55 ? 1 - (u - 0.55) / 0.45 : 1;
      alpha[i] = state[s + 5] * fade;
      i += 1;
    }
    this.buffers.flush(this.count);
  }

  setScale(scale) {
    this.material.uniforms.uScale.value = scale;
  }

  dispose() {
    this.buffers.geometry.dispose();
    this.material.dispose();
  }
}
