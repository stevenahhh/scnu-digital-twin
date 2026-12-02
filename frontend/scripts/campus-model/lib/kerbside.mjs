// Kerbside placement (EPSG:5186 metres). A board that stands along a footway belongs between the footway and the
// carriageway, so one whose estimated position falls inside a road parcel is stood just behind the nearest kerb:
// parallel to it, on the side away from the road, keeping its length, reading direction and its centre along the kerb.
// The kerbs are the road parcel edges that face another surface; the joints between two road parcels are not kerbs.

const CELL_M = 25;
const PROBE_M = 0.25;
const SAMPLE_M = 0.2;
const CANDIDATE_KERBS = 8;

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentDistance(x, y, [a, b]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

// Kerb edges of the road parcels and the surface test both placement steps share. A point's surface is the parcel of
// highest precedence containing it (the ground stage's rule), and it is road when that parcel's class is "road".
export function roadKerbs(parcels) {
  const grid = new Map();
  const key = (i, j) => `${i},${j}`;
  const boxes = parcels.map((p) => {
    const xs = p.ring.map(([x]) => x);
    const ys = p.ring.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  boxes.forEach((box, index) => {
    for (let i = Math.floor(box[0] / CELL_M); i <= Math.floor(box[2] / CELL_M); i += 1) {
      for (let j = Math.floor(box[1] / CELL_M); j <= Math.floor(box[3] / CELL_M); j += 1) {
        if (!grid.has(key(i, j))) grid.set(key(i, j), []);
        grid.get(key(i, j)).push(index);
      }
    }
  });
  const surfaceAt = (x, y) => {
    let best = null;
    for (const index of grid.get(key(Math.floor(x / CELL_M), Math.floor(y / CELL_M))) ?? []) {
      const [p, box] = [parcels[index], boxes[index]];
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      if (!inRing(x, y, p.ring) || (p.holes ?? []).some((hole) => inRing(x, y, hole))) continue;
      if (!best || p.precedence > best.precedence) best = p;
    }
    return best;
  };
  const isRoad = (x, y) => surfaceAt(x, y)?.class === "road";
  const edges = [];
  for (const p of parcels) {
    if (p.class !== "road") continue;
    for (const ring of [p.ring, ...(p.holes ?? [])]) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 0.05) return;
        const n = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const left = isRoad(mid[0] + n[0] * PROBE_M, mid[1] + n[1] * PROBE_M);
        const right = isRoad(mid[0] - n[0] * PROBE_M, mid[1] - n[1] * PROBE_M);
        if (left === right) return;
        const edge = [a, b];
        edge.out = left ? [-n[0], -n[1]] : n;
        edges.push(edge);
      });
    }
  }
  return { edges, isRoad };
}

function samples(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SAMPLE_M));
    for (let k = 1; k <= steps; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
  }
  return out;
}

// { status: "clear" } off the road; { status: "moved", geometry, shiftM, depthM } stood behind a kerb;
// { status: "too-deep", depthM } when the board stands further than maxShiftM inside the road, and
// { status: "blocked", depthM } when no nearby kerb leaves it fully off the road. Only those two are left in place.
export function kerbsidePlacement(geometry, { edges, isRoad }, { setbackM = 0.3, maxShiftM = 5 } = {}) {
  const points = geometry.type === "Point" ? [geometry.coordinates] : geometry.coordinates;
  const onRoad = samples(points).filter(([x, y]) => isRoad(x, y));
  if (onRoad.length === 0) return { status: "clear" };
  const nearestKerb = ([x, y]) => Math.min(...edges.map((edge) => segmentDistance(x, y, edge)));
  const depthM = Math.max(...onRoad.map(nearestKerb));
  if (depthM > maxShiftM) return { status: "too-deep", depthM };
  const [first, last] = [points[0], points.at(-1)];
  const centre = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
  const along = [last[0] - first[0], last[1] - first[1]];
  const half = Math.hypot(...along) / 2;
  const candidates = edges
    .map((edge) => ({ edge, distance: segmentDistance(...centre, edge) }))
    .sort((p, q) => p.distance - q.distance)
    .slice(0, CANDIDATE_KERBS);
  for (const { edge } of candidates) {
    const [a, b] = edge;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const t = Math.max(0, Math.min(length, (centre[0] - a[0]) * d[0] + (centre[1] - a[1]) * d[1]));
    const c = [a[0] + d[0] * t + edge.out[0] * setbackM, a[1] + d[1] * t + edge.out[1] * setbackM];
    const s = along[0] * d[0] + along[1] * d[1] >= 0 ? 1 : -1;
    const coordinates = geometry.type === "Point" ? c
      : [[c[0] - s * d[0] * half, c[1] - s * d[1] * half], [c[0] + s * d[0] * half, c[1] + s * d[1] * half]];
    const placed = geometry.type === "Point" ? [coordinates] : coordinates;
    if (samples(placed).some(([x, y]) => isRoad(x, y))) continue;
    return { status: "moved", geometry: { type: geometry.type, coordinates }, shiftM: Math.hypot(c[0] - centre[0], c[1] - centre[1]), depthM };
  }
  return { status: "blocked", depthM };
}
