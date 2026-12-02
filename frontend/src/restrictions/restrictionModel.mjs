// 도로 통행제한·건물 공사 알림(시뮬레이션 서버의 /api/simulation/restrictions)을 화면에 쓰는 순수 함수들.
import { densifyPolyline, polylineStrip, smoothPolyline } from "../utils/polyline.mjs";

const ROAD_CAUSE = Object.freeze({ construction: "공사", event: "행사", other: "통제" });
const BUILDING_STATUS = Object.freeze({ construction: "공사 중", event: "행사 중", other: "출입 주의" });
const ROAD_ACCESS = Object.freeze({ vehicles: "차량 통행 제한", all: "전면 통제" });

export const CAUSE_OPTIONS = Object.freeze([
  { value: "construction", label: "공사" },
  { value: "event", label: "행사" },
  { value: "other", label: "기타" },
]);
export const ACCESS_OPTIONS = Object.freeze([
  { value: "vehicles", label: "차량만 제한" },
  { value: "all", label: "전면 통제" },
]);

const isRestriction = (item) => typeof item?.id === "string" && typeof item.target_id === "string"
  && (item.target_type === "road" || item.target_type === "building") && Array.isArray(item.segments);

export const parseRestrictions = (body) => (Array.isArray(body?.restrictions) ? body.restrictions.filter(isRestriction) : []);

export function describeRestriction(item) {
  const status = item.target_type === "road"
    ? `${ROAD_CAUSE[item.cause] ?? ROAD_CAUSE.other} · ${ROAD_ACCESS[item.access] ?? ROAD_ACCESS.vehicles}`
    : BUILDING_STATUS[item.cause] ?? BUILDING_STATUS.other;
  return { title: item.target_name || item.target_id, status, detail: item.message || "" };
}

export const buildingNotice = (items, elementId) => items.find((item) => item.target_type === "building" && item.target_id === elementId) ?? null;

const nodeKey = ([x, z]) => `${Math.round(x * 100)}:${Math.round(z * 100)}`;
const lineLength = (line) => line.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - line[i][0], point[1] - line[i][1]), 0);
// 한 점에서 만나는 두 조각을 한 선으로 볼 수 있는 가장 큰 꺾임(라디안). 이보다 꺾이면 다른 길이다.
const MAX_BEND = (100 * Math.PI) / 180;
const MIN_PIECE_M = 0.05;

const heading = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
// 조각의 끝(end 0: 시작점, 1: 끝점)에서 조각 안쪽으로 향하는 방향.
const inwardHeading = (points, end) => (end === 0 ? heading(points[0], points[1]) : heading(points.at(-1), points.at(-2)));
// 한 점에서 만난 두 조각을 이어 지나갈 때의 꺾임: 안쪽 방향이 정반대면 0(직진)이다.
const bendBetween = (a, b) => Math.PI - Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// 도로 하나의 교통망 간선들(segments)을 길찾기 경로처럼 긴 선으로 잇는다. 같은 구간이 반대 방향으로 한 번 더 있는 중복 조각과 길이가 없는 조각은 버린다.
// 점마다 그 점에서 만나는 조각 쌍을 꺾임이 작은 순으로 짝지어(100도 미만) 교차로에서는 직진끼리 잇고 갈라지는 연결로는 따로 둔다.
// 이은 선 전체를 한 번에 다듬어야 조각 경계마다 띠가 꺾이거나 겹치지 않는다.
export function chainSegments(segments) {
  const seen = new Set();
  const pieces = [];
  for (const segment of segments) {
    if (!Array.isArray(segment) || segment.length < 2 || lineLength(segment) < MIN_PIECE_M) continue;
    const ends = [nodeKey(segment[0]), nodeKey(segment.at(-1))];
    // 끝점이 같아도 길이가 다르면(고리처럼 돌아오는 길과 지름길) 다른 조각이다. 반대 방향 중복은 끝점과 길이가 모두 같다.
    const signature = `${[...ends].sort().join("|")}|${Math.round(lineLength(segment))}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    pieces.push({ points: segment, ends });
  }
  const atNode = new Map();
  pieces.forEach((piece, index) => piece.ends.forEach((key, end) => atNode.set(key, [...(atNode.get(key) ?? []), { index, end }])));
  const link = new Map();
  const slot = ({ index, end }) => `${index}:${end}`;
  for (const ends of atNode.values()) {
    const pairs = [];
    for (let i = 0; i < ends.length; i += 1) {
      for (let j = i + 1; j < ends.length; j += 1) {
        if (ends[i].index === ends[j].index) continue;
        const bend = bendBetween(inwardHeading(pieces[ends[i].index].points, ends[i].end), inwardHeading(pieces[ends[j].index].points, ends[j].end));
        if (bend < MAX_BEND) pairs.push([bend, ends[i], ends[j]]);
      }
    }
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [, a, b] of pairs) {
      if (link.has(slot(a)) || link.has(slot(b))) continue;
      link.set(slot(a), b);
      link.set(slot(b), a);
    }
  }
  const used = new Set();
  // start(조각의 끝 하나)에서 시작해 반대쪽 끝의 짝을 따라가며 선을 만든다.
  const walk = (index, startEnd) => {
    let line = [];
    for (let current = { index, end: startEnd }; current && !used.has(current.index);) {
      used.add(current.index);
      const points = current.end === 0 ? pieces[current.index].points : [...pieces[current.index].points].reverse();
      line = line.length === 0 ? [...points] : [...line, ...points.slice(1)];
      current = link.get(slot({ index: current.index, end: 1 - current.end }));
    }
    return line;
  };
  const chains = [];
  // 짝이 없는 끝(선의 시작)부터 걷고, 남은 것은 고리이므로 아무 곳에서나 시작한다.
  pieces.forEach((_, index) => [0, 1].forEach((end) => {
    if (!used.has(index) && !link.has(slot({ index, end }))) chains.push(walk(index, end));
  }));
  pieces.forEach((_, index) => { if (!used.has(index)) chains.push(walk(index, 0)); });
  return chains;
}

// 시작점과 끝점이 같은 선(고리)은 smoothPolyline의 단순화가 시작-끝 선분을 기준으로 삼아 통째로 지워진다.
// 가장 긴 두 변의 가운데에서 두 갈래로 나눈다. 곧은 변 한가운데서 나눠야 모서리가 모두 갈래 안쪽에 들어가 둥글게 다듬어진다.
function openLoop(line) {
  if (line.length < 4 || nodeKey(line[0]) !== nodeKey(line.at(-1))) return [line];
  const ring = line.slice(0, -1);
  const edgeLength = (i) => Math.hypot(ring[(i + 1) % ring.length][0] - ring[i][0], ring[(i + 1) % ring.length][1] - ring[i][1]);
  const [first, second] = ring.map((_, i) => i).sort((a, b) => edgeLength(b) - edgeLength(a)).slice(0, 2).sort((a, b) => a - b);
  const midpoint = (i) => {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const [m1, m2] = [midpoint(first), midpoint(second)];
  return [
    [m1, ...ring.slice(first + 1, second + 1), m2],
    [m2, ...ring.slice(second + 1), ...ring.slice(0, first + 1), m1],
  ];
}

// 통제 구간의 줄무늬 띠. segments는 시뮬레이션 좌표 [x, z] 선들이고, toWorld([x, z])가 장면 좌표 [x, y, z]를 준다.
// 간선을 이어 긴 선으로 만든 뒤(chainSegments) 길찾기 경로와 같은 방식으로 잔떨림을 지우고 모서리를 둥글게 다듬어(smoothPolyline)
// stripe 길이로 나눠 하나로 이어진 띠(polylineStrip)로 펼친다.
// 사각형마다 꼭짓점 넷을 따로 두어 줄무늬 색이 섞이지 않게 하고, 줄무늬는 선을 따라 잰 거리로 번갈아 칠한다.
export function restrictionRibbon(segments, toWorld, { halfWidth = 3, stripe = 3 } = {}) {
  const positions = [];
  const indices = [];
  const stripes = [];
  for (const segment of chainSegments(segments).flatMap(openLoop)) {
    const line = densifyPolyline(smoothPolyline(segment), stripe);
    if (line.length < 2) continue;
    const { left, right } = polylineStrip(line, halfWidth);
    let travelled = 0;
    for (let i = 0; i + 1 < line.length; i += 1) {
      const length = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
      const base = positions.length / 3;
      positions.push(...toWorld(left[i]), ...toWorld(right[i]), ...toWorld(left[i + 1]), ...toWorld(right[i + 1]));
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      stripes.push(Number.isFinite(stripe) ? Math.floor((travelled + length / 2) / stripe) % 2 : 0);
      travelled += length;
    }
  }
  return { positions, indices, stripes };
}

// 도로 이름표를 놓을 자리: 통제 구간 전체 길이의 절반 지점.
export function roadLabelPoint(segments) {
  const pieces = segments.flatMap((line) => line.slice(1).map((point, i) => [line[i], point, Math.hypot(point[0] - line[i][0], point[1] - line[i][1])]));
  let remaining = pieces.reduce((sum, piece) => sum + piece[2], 0) / 2;
  for (const [a, b, length] of pieces) {
    if (length > 0 && remaining <= length) return [a[0] + ((b[0] - a[0]) * remaining) / length, a[1] + ((b[1] - a[1]) * remaining) / length];
    remaining -= length;
  }
  return null;
}
