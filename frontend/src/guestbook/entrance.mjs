// 방명록 입장 연출의 경로와 시간표(5초). 좌표는 교통 시뮬레이션 좌표(m, x=동, z=북, D4 기준점이 원점)다.
// 공과대학 3호관의 북쪽 끝면 중앙에서 면에 수직으로 distance만큼 떨어진 곳에서 출발해 면까지 걷고, 마지막 0.6초에 건물 안으로 사라진다.
// 이전에는 모델 정문 ENT_D4_E1(동쪽 면의 남향 단차, 시뮬레이션 좌표 16.83, 19.62)로 걸어 들어갔다. 남쪽(-z)에서 다가가면 문이 건물 오른쪽 끝에 치우쳐 있어서
// 반대쪽(북쪽) 면의 중앙으로 옮겼다.
export const ENTRANCE_MS = 5000;
// 북쪽 끝면은 계단실 돌출부의 바깥면이다. campus-v2.glb BLD_D4 정점을 시뮬레이션 좌표로 바꾸면 모서리가 (10.19, 54.49)와
// (20.71, 51.75)이고(폭 10.87 m), 그 중점이 D4_DOOR다. 돌출부 뒤 본체 북쪽 면((2.15, 51.76)~(25.56, 45.66))의 중앙과는 면 방향으로 0.43 m 차이다.
export const D4_DOOR = Object.freeze({ x: 15.45, z: 53.12 });
// 걷는 방향만 정하는 점: 문에서 면의 바깥 법선 (0.252, 0.968) 방향으로 10 m.
export const D4_APPROACH = Object.freeze({ x: 17.97, z: 62.8 });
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
