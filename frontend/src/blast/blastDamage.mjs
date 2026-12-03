// 폭파 시뮬레이션의 피해 규칙. three를 불러오지 않는 순수 함수만 둔다.

const FULL_DAMAGE_SHARE = 0.35;
const REACH_SHARE = 1.25;
const RIM_SHARE = 0.6;
const RIM_HEIGHT_SHARE = 0.25;

const smoothstep = (t) => t * t * (3 - 2 * t);

// 폭심에서 distance(m) 떨어진 대상이 한 번의 폭발로 잃는 체력(0..1).
// 반경의 35% 안은 전부 잃고, 반경의 125%에서 0이 되도록 부드럽게 줄어든다.
export function blastDamage(distance, radius) {
  const t = (distance / radius - FULL_DAMAGE_SHARE) / (REACH_SHARE - FULL_DAMAGE_SHARE);
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return 1 - smoothstep(t);
}

export const nextHealth = (health, damage) => Math.max(0, health - damage);

export function damageStage(health) {
  if (health >= 1) return "intact";
  if (health > 0.8) return "scorched";
  if (health > 0.35) return "damaged";
  return "collapsed";
}

const POSES = Object.freeze({
  intact: Object.freeze({ scaleY: 1, tiltDeg: 0 }),
  scorched: Object.freeze({ scaleY: 1, tiltDeg: 0 }),
  damaged: Object.freeze({ scaleY: 0.72, tiltDeg: 6 }),
  collapsed: Object.freeze({ scaleY: 0.07, tiltDeg: 9 }),
});

// 단계별 건물 자세: 높이 배율과 폭심 반대쪽으로 기우는 각도.
export const collapsePose = (stage) => ({ ...POSES[stage] });

// 크레이터 중심에서 r(m) 떨어진 지면의 높이 변화(m). 안쪽은 포물면 그릇, 가장자리 밖으로는 흙이 쌓인 둔덕이 생긴다.
export function craterProfile(r, { radius, depth }) {
  if (r < radius) {
    const u = r / radius;
    return -depth * (1 - u * u);
  }
  const rimWidth = radius * RIM_SHARE;
  if (r >= radius + rimWidth) return 0;
  return depth * RIM_HEIGHT_SHARE * Math.sin((Math.PI * (r - radius)) / rimWidth);
}

// 수평면에서 점(x, z)과 건물 바닥 사각형 사이의 거리. 안쪽이면 0이다.
export function distanceToFootprint(x, z, { minX, maxX, minZ, maxZ }) {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  return Math.hypot(dx, dz);
}
