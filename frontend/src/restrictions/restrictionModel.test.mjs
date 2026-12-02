import assert from "node:assert/strict";
import test from "node:test";
import {
  chainSegments, buildingNotice, describeRestriction, parseRestrictions, restrictionRibbon, roadLabelPoint } from "./restrictionModel.mjs";

const road = { id: "RST_0001", target_type: "road", target_id: "RD_060", target_name: "정문로", cause: "construction", access: "vehicles", message: "포장 공사", segments: [[[0, 0], [10, 0]]], affected_edges: 1 };
const building = { id: "RST_0002", target_type: "building", target_id: "BLD_C1", target_name: "도서관", cause: "event", access: null, message: "", segments: [], affected_edges: 0 };

test("the list keeps well-formed restrictions and survives any other response", () => {
  assert.deepEqual(parseRestrictions({ restrictions: [road, { id: 3 }, building] }).map((item) => item.id), ["RST_0001", "RST_0002"]);
  assert.deepEqual(parseRestrictions({ base_weather: null }), []);
  assert.deepEqual(parseRestrictions(null), []);
});

test("each restriction reads as a cause and what it means", () => {
  assert.deepEqual(describeRestriction(road), { title: "정문로", status: "공사 · 차량 통행 제한", detail: "포장 공사" });
  assert.deepEqual(describeRestriction({ ...road, cause: "event", access: "all", message: "" }), { title: "정문로", status: "행사 · 전면 통제", detail: "" });
  assert.equal(describeRestriction({ ...building, cause: "construction" }).status, "공사 중");
  assert.equal(describeRestriction(building).status, "행사 중");
});

test("a building notice matches the selected element and ignores roads", () => {
  assert.equal(buildingNotice([road, building], "BLD_C1").id, "RST_0002");
  assert.equal(buildingNotice([road, building], "RD_060"), null);
  assert.equal(buildingNotice([road], null), null);
});

test("the ribbon alternates stripes along the road at the requested width", () => {
  const ribbon = restrictionRibbon([[[0, 0], [10, 0]]], ([x, z]) => [x, 1, z], { halfWidth: 2, stripe: 2.5 });
  assert.equal(ribbon.stripes.length, 4);
  assert.deepEqual([...ribbon.stripes], [0, 1, 0, 1]);
  assert.equal(ribbon.positions.length, 4 * 4 * 3);
  assert.equal(ribbon.indices.length, 4 * 6);
  assert.deepEqual([...ribbon.positions.slice(0, 6)], [0, 1, 2, 0, 1, -2]);
});

test("the ribbon rounds a corner and its pieces join edge to edge", () => {
  const ribbon = restrictionRibbon([[[0, 0], [20, 0], [20, 20]]], ([x, z]) => [x, 0, z], { halfWidth: 1, stripe: 3 });
  const quads = ribbon.positions.length / 12;
  assert.ok(quads > 14, `a 40 m road in 3 m stripes plus the rounded corner, got ${quads} pieces`);
  for (let quad = 0; quad + 1 < quads; quad += 1) {
    const end = ribbon.positions.slice(quad * 12 + 6, quad * 12 + 12);
    const next = ribbon.positions.slice((quad + 1) * 12, (quad + 1) * 12 + 6);
    end.forEach((value, i) => assert.ok(Math.abs(value - next[i]) < 1e-9, `piece ${quad} leaves a gap`));
  }
  // the sharp corner at (20, 0) is cut: no vertex of the centre line sits on it
  assert.ok(!ribbon.positions.some((_, i) => i % 3 === 0 && Math.abs(ribbon.positions[i] - 21) < 1e-6 && Math.abs(ribbon.positions[i + 2] + 1) < 1e-6));
});

test("the ribbon skips zero-length pieces and the label sits halfway along the road", () => {
  assert.equal(restrictionRibbon([[[1, 1], [1, 1]]], ([x, z]) => [x, 0, z]).indices.length, 0);
  assert.deepEqual(roadLabelPoint([[[0, 0], [10, 0]], [[10, 0], [10, 30]]]), [10, 10]);
  assert.equal(roadLabelPoint([]), null);
});


test("road pieces are joined like a route: reversed duplicates and empty pieces dropped, straight on through a junction, a side branch kept apart", () => {
  const a = [[0, 0], [10, 0]];
  const b = [[10, 0], [20, 5]];
  const reversedB = [[20, 5], [10, 0]];
  const c = [[30, 5], [20, 5]];
  const branch = [[10, 0], [10, 15]];
  assert.deepEqual(chainSegments([b, a, reversedB, c]), [[[0, 0], [10, 0], [20, 5], [30, 5]]]);
  // at (10, 0) b bends 27 degrees and the branch 90: the line goes on into b, the branch stays its own line
  const byLength = (lines) => [...lines].sort((x, y) => y.length - x.length);
  assert.deepEqual(byLength(chainSegments([a, b, branch])), [[[0, 0], [10, 0], [20, 5]], [[10, 0], [10, 15]]]);
  assert.deepEqual(chainSegments([a, [[10, 0], [10, 0]]]), [a]);
  // a loop and a shortcut between the same two points are two different stretches
  const loop = [[0, 0], [0, 20], [10, 20], [10, 0]];
  const shortcut = [[0, 0], [10, 0]];
  const total = (lines) => lines.reduce((sum, line) => sum + line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0), 0);
  assert.equal(total(chainSegments([shortcut, loop])), 10 + 50);
  assert.deepEqual(chainSegments([]), []);
});

test("a closure drawn from separate pieces is one continuous ribbon with a rounded joint, as the route is drawn", () => {
  const pieces = [[[0, 0], [20, 0]], [[20, 0], [20, 20]]];
  const ribbon = restrictionRibbon(pieces, ([x, z]) => [x, 0, z], { halfWidth: 1, stripe: Number.POSITIVE_INFINITY });
  const quads = ribbon.positions.length / 12;
  // one chain: every quad starts where the previous one ended
  for (let quad = 0; quad + 1 < quads; quad += 1) {
    assert.deepEqual(ribbon.positions.slice(quad * 12 + 6, quad * 12 + 12), ribbon.positions.slice((quad + 1) * 12, (quad + 1) * 12 + 6));
  }
  // the 90 degree corner at (20, 0) is cut by the smoothing, as it is on the route
  const xs = []; for (let i = 0; i < ribbon.positions.length; i += 3) xs.push([ribbon.positions[i], ribbon.positions[i + 2]]);
  assert.ok(!xs.some(([x, z]) => Math.abs(x - 21) < 1e-6 && Math.abs(z + 1) < 1e-6));
  assert.ok(quads > 2);
});


test("a closure that closes on itself (a loop drive) is still drawn all the way round", () => {
  const sides = [[[0, 0], [40, 0]], [[40, 0], [40, 40]], [[40, 40], [0, 40]], [[0, 40], [0, 0]]];
  const ribbon = restrictionRibbon(sides, ([x, z]) => [x, 0, z], { halfWidth: 1, stripe: Number.POSITIVE_INFINITY });
  const points = [];
  for (let i = 0; i < ribbon.positions.length; i += 3) points.push([ribbon.positions[i], ribbon.positions[i + 2]]);
  // every side's midpoint lies on the ribbon
  for (const [x, z] of [[20, 0], [40, 20], [20, 40], [0, 20]]) {
    assert.ok(points.some(([px, pz]) => Math.hypot(px - x, pz - z) < 6), `side at ${x},${z} is drawn`);
  }
  // every corner is rounded like the route's corners: no ribbon edge reaches the sharp outer corner
  for (const [x, z] of [[41, -1], [41, 41], [-1, 41], [-1, -1]]) {
    assert.ok(!points.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.5), `corner at ${x},${z} is rounded`);
  }
});
