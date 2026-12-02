// 방명록 입장 연출의 경로와 시간표(5초). 좌표는 교통 시뮬레이션 좌표(m, x=동, z=북, D4 기준점이 원점)다.
// 공과대학 3호관 실험동(남쪽 동)의 통로 쪽 면 중앙에서 면에 수직으로 distance만큼 떨어진 통로에서 출발해 면까지 걷고,
// 마지막 0.6초에 건물 안으로 사라진다. 이 면은 교수동(북쪽 동) 입구 ENT_D4_E1(16.83, 19.62)이 바라보는 면이고, 두 동 사이 통로 위로는
// 9 m 높이부터 연결동이 덮고 있다. 사용자 확인(2026-12-02): 입구는 교수동 문의 맞은편, 실험동 같은 면의 중앙이다.
export const ENTRANCE_MS = 5000;
// 실험동 통로 쪽 면: data/building-forms.json BLD_D4 masses[0](6층 본체)의 (-11.67, 5.95)~(13.97, -0.9) 변(시뮬레이션 좌표, 길이 26.54 m).
// 그 중점이 D4_DOOR다.
export const D4_DOOR = Object.freeze({ x: 1.15, z: 2.53 });
// 걷는 방향만 정하는 점: 문에서 면의 바깥(통로 쪽) 법선 (0.258, 0.966) 방향으로 10 m.
export const D4_APPROACH = Object.freeze({ x: 3.73, z: 12.19 });
// 카메라 자리: 통로 동쪽 입구 밖(연결동 바닥면 밖)의 눈높이. 통로 안을 들여다보며 걸어오는 방문객과 들어갈 면을 함께 잡는다.
export const D4_SHOT = Object.freeze({ x: 22, z: 9 });
export const WALK_DISTANCE_M = 11;
const FADE_MS = 600;
const WALK_MS = ENTRANCE_MS - FADE_MS;
// 문 앞에서 멈추지 않고 문턱 안쪽(1.2 m)까지 걸어 들어간다.
const INSIDE_M = 1.2;

export function entrancePath(door = D4_DOOR, approach = D4_APPROACH, distance = WALK_DISTANCE_M) {
  const dx = approach.x - door.x;
  const dz = approach.z - door.z;
  const length = Math.hypot(dx, dz) || 1;
  const out = { x: dx / length, z: dz / length };
  return {
    door: { x: door.x, z: door.z },
    start: { x: door.x + out.x * distance, z: door.z + out.z * distance },
    inside: { x: door.x - out.x * INSIDE_M, z: door.z - out.z * INSIDE_M },
    // 진행 방향(문 쪽)의 시뮬레이션 좌표 방위: atan2(dx, dz), 북쪽이 0.
    heading: Math.atan2(-out.x, -out.z),
  };
}

const easeOutSine = (t) => Math.sin((t * Math.PI) / 2);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, k) => a + (b - a) * k;

// 카메라 비행 한 시점. 높이는 수평 이동과 따로 보간한다. 올라갈 때는 먼저 오르고 내려갈 때는 마지막에 내려와서,
// 건물 옆 낮은 시점과 캠퍼스 전경 사이를 오가는 동안 벽을 뚫고 지나가지 않는다.
export function liftedView(from, to, t) {
  const k = Math.min(Math.max(t, 0), 1);
  const across = easeInOut(k);
  const rising = to.position[1] >= from.position[1];
  const up = rising ? 1 - (1 - k) ** 3 : k ** 3;
  return {
    position: [lerp(from.position[0], to.position[0], across), lerp(from.position[1], to.position[1], up), lerp(from.position[2], to.position[2], across)],
    target: from.target.map((value, i) => lerp(value, to.target[i], across)),
  };
}

// elapsedMs 시점의 위치·불투명도·종료 여부. 걷기는 일정한 속도로 시작해 문 앞에서 살짝 느려진다.
export function entranceFrame(path, elapsedMs) {
  const t = Math.min(Math.max(elapsedMs, 0), ENTRANCE_MS);
  const walk = Math.min(t / WALK_MS, 1);
  const eased = walk < 0.8 ? walk : 0.8 + 0.2 * easeOutSine((walk - 0.8) / 0.2);
  const target = t <= WALK_MS ? path.door : path.inside;
  const from = t <= WALK_MS ? path.start : path.door;
  const k = t <= WALK_MS ? eased : (t - WALK_MS) / FADE_MS;
  return {
    x: from.x + (target.x - from.x) * k,
    z: from.z + (target.z - from.z) * k,
    heading: path.heading,
    opacity: t <= WALK_MS ? 1 : 1 - (t - WALK_MS) / FADE_MS,
    walking: t < ENTRANCE_MS,
    done: t >= ENTRANCE_MS,
  };
}
