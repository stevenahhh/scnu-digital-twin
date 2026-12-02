import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { prefersReducedMotion } from "../camera/useFlyTo.mjs";
import { RAIN_HEX, SNOW_HEX } from "../ui/sceneTokens.mjs";
import { precipitationParticleCount, precipitationVolume } from "./weatherEffects.mjs";

// 입자 위치는 월드에 고정된 격자를 상자(카메라가 보는 지점 가운데, 가로 2*half, 높이 height) 안에서 감아 돌려 정한다.
// 카메라를 옮기면 상자만 따라가고 입자는 제자리에 있으므로, 빗줄기가 화면에 붙어 다니지 않는다.
const VERTEX_COMMON = /* glsl */ `
  uniform float uTime;
  uniform float uHalf;
  uniform float uHeight;
  uniform float uSpeed;
  uniform vec3 uCenter;
  uniform vec2 uWind;
  attribute vec3 seed;
  vec3 particlePosition(float speedJitter) {
    float span = 2.0 * uHalf;
    float fall = fract(seed.y - uTime * uSpeed * speedJitter / uHeight);
    vec2 drift = uWind * uTime * uSpeed * 0.25;
    vec2 low = uCenter.xz - uHalf;
    vec2 xz = low + mod(seed.xz * span + drift - low, span);
    return vec3(xz.x, uCenter.y - uHeight * 0.25 + fall * uHeight, xz.y);
  }
`;

const RAIN_VERTEX = /* glsl */ `
  ${VERTEX_COMMON}
  uniform float uLength;
  attribute float tip;
  varying float vTip;
  void main() {
    vec3 p = particlePosition(0.85 + 0.3 * seed.x);
    p += tip * uLength * vec3(-uWind.x * 0.25, 1.0, -uWind.y * 0.25);
    vTip = tip;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vTip;
  void main() { gl_FragColor = vec4(uColor, uOpacity * mix(1.0, 0.15, vTip)); }
`;

const SNOW_VERTEX = /* glsl */ `
  ${VERTEX_COMMON}
  uniform float uSize;
  void main() {
    vec3 p = particlePosition(0.7 + 0.6 * seed.z);
    p.x += sin(uTime * 0.9 + seed.x * 40.0) * uHalf * 0.012;
    p.z += cos(uTime * 0.7 + seed.z * 40.0) * uHalf * 0.012;
    vec4 view = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(uSize / -view.z, 2.5, 9.0);
  }
`;
const SNOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(uColor, uOpacity * smoothstep(0.5, 0.15, d));
  }
`;

// 장면 단위/초 대신 상자 높이에 비례한 낙하 속도: 멀리서 봐도 빗줄기가 내리는 것이 보이게 한 연출값(ASSUMED).
const STYLE = {
  rain: { speed: 0.9, color: RAIN_HEX, opacity: 0.65 },
  snow: { speed: 0.12, color: SNOW_HEX, opacity: 0.9 },
};
const WIND = new THREE.Vector2(0.35, 0.15);

function useParticles(kind, count) {
  return useMemo(() => {
    const random = mulberry32(count * 7919 + (kind === "rain" ? 1 : 2));
    const geometry = new THREE.BufferGeometry();
    const vertices = kind === "rain" ? 2 : 1;
    const seeds = new Float32Array(count * vertices * 3);
    const tips = new Float32Array(count * vertices);
    for (let i = 0; i < count; i += 1) {
      const seed = [random(), random(), random()];
      for (let v = 0; v < vertices; v += 1) {
        seeds.set(seed, (i * vertices + v) * 3);
        tips[i * vertices + v] = v;
      }
    }
    geometry.setAttribute("seed", new THREE.BufferAttribute(seeds, 3));
    // three needs a position attribute to size the draw call; the shader computes the real position from seed.
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * vertices * 3), 3));
    if (kind === "rain") geometry.setAttribute("tip", new THREE.BufferAttribute(tips, 1));
    const style = STYLE[kind];
    const material = new THREE.ShaderMaterial({
      vertexShader: kind === "rain" ? RAIN_VERTEX : SNOW_VERTEX,
      fragmentShader: kind === "rain" ? RAIN_FRAGMENT : SNOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uHalf: { value: 100 }, uHeight: { value: 120 }, uSpeed: { value: 100 },
        uCenter: { value: new THREE.Vector3() }, uWind: { value: WIND }, uLength: { value: 3 }, uSize: { value: 200 },
        uColor: { value: new THREE.Color(style.color) }, uOpacity: { value: style.opacity },
      },
    });
    return { geometry, material, style };
  }, [kind, count]);
}

// 시드가 같으면 같은 배치(렌더마다 입자가 뛰지 않게).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function Particles({ kind, count, controlsRef }) {
  const { geometry, material, style } = useParticles(kind, count);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  const still = useMemo(() => prefersReducedMotion(), []);
  useFrame((state, delta) => {
    const controls = controlsRef.current;
    if (!controls?.object) return;
    const { halfWidth, height } = precipitationVolume(controls.object.position.distanceTo(controls.target));
    const u = material.uniforms;
    u.uCenter.value.copy(controls.target);
    u.uHalf.value = halfWidth;
    u.uHeight.value = height;
    u.uSpeed.value = height * style.speed;
    u.uLength.value = halfWidth * 0.035;
    u.uSize.value = halfWidth * 5;
    // 움직임 줄이기 설정이면 입자는 그대로 두고 그리기만 한다
    if (!still) {
      u.uTime.value += Math.min(delta, 0.1);
      state.invalidate();
    }
  });
  return kind === "rain"
    ? <lineSegments geometry={geometry} material={material} frustumCulled={false} renderOrder={6} raycast={() => null} />
    : <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} raycast={() => null} />;
}

// 비·눈·진눈깨비 입자(weatherEffects.mapWeatherEffects의 종류와 세기). 진눈깨비는 빗줄기와 눈송이를 반씩 섞는다.
export function PrecipitationLayer({ kind, intensity, quality, controlsRef }) {
  const count = precipitationParticleCount(kind, intensity, quality);
  if (!count) return null;
  if (kind === "sleet") {
    return (
      <>
        <Particles kind="rain" count={Math.round(count / 2)} controlsRef={controlsRef} />
        <Particles kind="snow" count={Math.round(count / 2)} controlsRef={controlsRef} />
      </>
    );
  }
  return <Particles kind={kind} count={count} controlsRef={controlsRef} />;
}
