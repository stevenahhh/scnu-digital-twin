// 건물 간 길찾기의 순수 부분: 요청 주소, 응답 검사, 요약 문구, 방향 화살표 자리, 출발·도착 상태.
// 경로는 시뮬레이션 보행 경로망 위의 추정 경로이고(GET /api/simulation/route), 도보·차량을 가리지 않고 하나만 보여 준다.

export const ROUTE_PATH = "/api/simulation/route";

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const round2 = (value) => Math.round(value * 100) / 100;

/** 레지스트리 항목을 출발·도착 지점으로. 지도 위 자리(position)가 없는 항목은 고를 수 없다. */
export function endpointFromEntry(entry) {
  if (!entry?.elementId || !Array.isArray(entry.position)) return null;
  return { elementId: entry.elementId, name: entry.displayName || entry.elementId, position: entry.position };
}

/** start/end는 시뮬레이션 좌표 { elementId, x, z }다. */
export function routeQuery(start, end) {
  const params = new URLSearchParams({
    from_x: String(round2(start.x)), from_z: String(round2(start.z)),
    to_x: String(round2(end.x)), to_z: String(round2(end.z)),
    from_id: start.elementId, to_id: end.elementId,
  });
  return `${ROUTE_PATH}?${params}`;
}

export function parseRoute(body) {
  const points = body?.points;
  if (!Array.isArray(points) || points.length < 2) return null;
  if (!points.every((point) => Array.isArray(point) && finite(point[0]) && finite(point[1]))) return null;
  if (!finite(body.length_m) || body.length_m <= 0 || !finite(body.walking_minutes)) return null;
  return { points, lengthM: body.length_m, minutes: body.walking_minutes, basis: typeof body.basis === "string" ? body.basis : "" };
}

export function describeRoute(route) {
  const distance = route.lengthM >= 1000 ? `${(route.lengthM / 1000).toFixed(1)} km` : `${Math.round(route.lengthM)} m`;
  return { distance, duration: `도보 약 ${route.minutes}분`, estimate: "추정" };
}

/** 선을 따라 spacing마다 { x, z, angle }. angle은 진행 방향의 y축 회전(atan2(dx, dz))이다. */
export function routeChevrons(points, { spacing = 12, start = spacing / 2 } = {}) {
  const marks = [];
  let next = start;
  let travelled = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) continue;
    const angle = Math.atan2(bx - ax, bz - az);
    while (next <= travelled + length) {
      const t = (next - travelled) / length;
      marks.push({ x: round2(ax + (bx - ax) * t), z: round2(az + (bz - az) * t), angle });
      next += spacing;
    }
    travelled += length;
  }
  return marks;
}

const keyOf = (from, to) => (from && to && from.elementId !== to.elementId ? `${from.elementId}>${to.elementId}` : null);

function settle(from, to) {
  const requestKey = keyOf(from, to);
  const status = from && to ? (requestKey ? "pending" : "same") : "idle";
  return { from, to, requestKey, status, route: null, error: null };
}

// 출발·도착과 그 쌍의 응답. requestKey가 바뀌면 이전 쌍의 응답(resolve/fail)은 버린다.
export function createCampusRouteStore() {
  let state = settle(null, null);
  const listeners = new Set();
  const update = (change) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setEndpoint(role, endpoint) {
      update(settle(role === "from" ? endpoint : state.from, role === "to" ? endpoint : state.to));
    },
    swap() { update(settle(state.to, state.from)); },
    clear() { update(settle(null, null)); },
    begin(key) { if (key === state.requestKey) update({ status: "loading", error: null }); },
    resolve(key, route) {
      if (key !== state.requestKey) return;
      update(route ? { status: "ready", route, error: null } : { status: "error", route: null, error: "경로 응답을 해석할 수 없습니다" });
    },
    fail(key, message) { if (key === state.requestKey) update({ status: "error", route: null, error: message }); },
  };
}
