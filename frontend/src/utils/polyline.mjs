// 지면에 그리는 선(길찾기 경로, 통제 구간)을 다듬고 띠로 펼치는 순수 함수들. 점은 [x, z]다.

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
 * 선을 띠로 그리기 좋게 다듬는다: tolerance 안의 잔떨림과 일직선 위 점을 지우고(Douglas-Peucker),
 * 안쪽 꼭짓점을 iterations번 깎아 모서리를 둥글게 한다(Chaikin). 양 끝점은 그대로다.
 */
export function smoothPolyline(points, { tolerance = 1.5, iterations = 3 } = {}) {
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
export function polylineStrip(points, halfWidth) {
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

/** 길이가 maxLength보다 긴 마디를 같은 길이로 나눈다. 꼭짓점은 그대로 남는다(줄무늬 띠가 꼭짓점에서도 이어지게). */
export function densifyPolyline(points, maxLength) {
  if (!Number.isFinite(maxLength) || points.length < 2) return points;
  const out = [points[0]];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLength - 1e-9));
    for (let k = 1; k <= pieces; k += 1) out.push(k === pieces ? points[i + 1] : [ax + ((bx - ax) * k) / pieces, az + ((bz - az) * k) / pieces]);
  }
  return out;
}
