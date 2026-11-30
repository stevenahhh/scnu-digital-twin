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

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, az] = points[0];
  const [bx, bz] = points.at(-1);
  const length = Math.hypot(bx - ax, bz - az) || 1e-9;
  let farthest = 0;
  let index = 0;
  for (let i = 1; i + 1 < points.length; i += 1) {
    const [px, pz] = points[i];
    const distance = Math.abs((bx - ax) * (az - pz) - (ax - px) * (bz - az)) / length;
    if (distance > farthest) [farthest, index] = [distance, i];
  }
  if (farthest <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

/**
 * 교통망 선을 띠로 그리기 좋게 다듬는다: tolerance 안의 잔떨림과 일직선 위 점을 지우고(Douglas-Peucker),
 * 안쪽 꼭짓점을 iterations번 깎아 모서리를 둥글게 한다(Chaikin). 양 끝점은 그대로다.
 */
export function smoothRoute(points, { tolerance = 1.5, iterations = 3 } = {}) {
  let line = simplify(points.filter((point, i) => i === 0 || Math.hypot(point[0] - points[i - 1][0], point[1] - points[i - 1][1]) > 1e-6), tolerance);
  for (let round = 0; round < iterations && line.length > 2; round += 1) {
    const next = [line[0]];
    for (let i = 1; i + 1 < line.length; i += 1) {
      const [px, pz] = line[i - 1];
      const [cx, cz] = line[i];
      const [nx, nz] = line[i + 1];
      next.push([cx + (px - cx) * 0.25, cz + (pz - cz) * 0.25], [cx + (nx - cx) * 0.25, cz + (nz - cz) * 0.25]);
    }
    next.push(line.at(-1));
    line = next;
  }
  return line;
}

/**
 * 선의 양쪽 halfWidth 띠 가장자리 { left, right }. 꼭짓점에서는 앞뒤 선분 법선의 합 방향(miter)으로 이어 틈이나 겹침이 없다.
 * left는 진행 방향 기준 왼쪽(법선 (-dz, dx))이고, 아주 날카로운 꼭짓점의 miter는 halfWidth의 3배로 자른다.
 */
export function routeStrip(points, halfWidth) {
  const normals = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const dx = points[i + 1][0] - points[i][0];
    const dz = points[i + 1][1] - points[i][1];
    const length = Math.hypot(dx, dz) || 1e-9;
    normals.push([-dz / length, dx / length]);
  }
  const left = [];
  const right = [];
  points.forEach(([x, z], i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    let [mx, mz] = [a[0] + b[0], a[1] + b[1]];
    const size = Math.hypot(mx, mz);
    [mx, mz] = size < 1e-9 ? b : [mx / size, mz / size];
    const scale = Math.min(3, 1 / Math.max(1e-9, mx * b[0] + mz * b[1])) * halfWidth;
    left.push([x + mx * scale, z + mz * scale]);
    right.push([x - mx * scale, z - mz * scale]);
  });
  return { left, right };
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
