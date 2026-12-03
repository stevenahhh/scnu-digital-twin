import * as THREE from "three";
import { createPointGeometry, createPointMaterial } from "./particleField.js";

// 핵무기의 버섯구름. 입자마다 구름 모양 안의 고정 좌표(토러스 머리, 기둥, 바닥 먼지띠)를 갖고,
// 매 프레임 구름 중심과 크기에 맞춰 다시 놓는다. 머리는 τ 시간상수로 height까지 올라간다.
const CAP = 520;
const STEM = 260;
const SKIRT = 160;
const RISE_SECONDS = 6;
const FADE_START = 40;
const FADE_SECONDS = 18;

const HOT = new THREE.Color("#fff1c4");
const FIRE = new THREE.Color("#ff7a26");
const SMOKE = new THREE.Color("#6d5a4f");
const DUST = new THREE.Color("#8a7660");

export function createMushroomCloud(center, height) {
  const total = CAP + STEM + SKIRT;
  const buffers = createPointGeometry(total);
  const material = createPointMaterial();
  const points = new THREE.Points(buffers.geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  const shape = Array.from({ length: total }, (_, index) => ({
    kind: index < CAP ? "cap" : index < CAP + STEM ? "stem" : "skirt",
    theta: Math.random() * Math.PI * 2,
    phi: Math.random() * Math.PI * 2,
    u: Math.random(),
    jitter: 0.75 + Math.random() * 0.5,
    heat: Math.random(),
  }));
  const color = new THREE.Color();
  let t = 0;

  function update(dt) {
    t += dt;
    const rise = 1 - Math.exp(-t / RISE_SECONDS);
    const capY = height * (0.08 + 0.92 * rise);
    const capMajor = height * 0.28 * (0.35 + 0.65 * rise);
    const capMinor = capMajor * 0.55;
    const stemRadius = height * 0.06 * (0.5 + 0.5 * rise);
    const skirtRadius = height * 0.5 * Math.min(1, t / 8);
    const fade = t < FADE_START ? 1 : Math.max(0, 1 - (t - FADE_START) / FADE_SECONDS);
    const { position, color: colors, size, alpha } = buffers;
    shape.forEach((particle, i) => {
      let x;
      let y;
      let z;
      let radius;
      if (particle.kind === "cap") {
        const ring = capMajor + capMinor * Math.cos(particle.phi) * particle.u;
        x = Math.cos(particle.theta) * ring;
        z = Math.sin(particle.theta) * ring;
        y = capY + capMinor * 0.8 * Math.sin(particle.phi) * particle.u;
        radius = capMinor * 0.9 * particle.jitter;
      } else if (particle.kind === "stem") {
        const r = stemRadius * (1 + (1 - particle.u) * 0.8) * particle.jitter * 0.6;
        x = Math.cos(particle.theta) * r;
        z = Math.sin(particle.theta) * r;
        y = capY * particle.u;
        radius = stemRadius * 1.6 * particle.jitter;
      } else {
        const r = skirtRadius * (0.4 + 0.6 * particle.u);
        x = Math.cos(particle.theta) * r;
        z = Math.sin(particle.theta) * r;
        y = height * 0.03 * particle.jitter;
        radius = height * 0.07 * particle.jitter;
      }
      position.set([center.x + x, center.y + y, center.z + z], i * 3);
      const cooling = Math.min(1, Math.max(0, (t - 0.6) / (4 + particle.heat * 8)));
      if (particle.kind === "skirt") color.copy(DUST);
      else if (t < 0.6) color.copy(HOT);
      else color.copy(FIRE).lerp(SMOKE, cooling);
      colors.set([color.r, color.g, color.b], i * 3);
      size[i] = radius * 2;
      alpha[i] = (particle.kind === "skirt" ? 0.55 : 0.85) * fade * Math.min(1, t * 3);
    });
    buffers.flush(total);
    return fade > 0;
  }

  return {
    points,
    update,
    setScale: (scale) => { material.uniforms.uScale.value = scale; },
    dispose() {
      buffers.geometry.dispose();
      material.dispose();
    },
  };
}
