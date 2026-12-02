// Kerbside placement of free-standing boards: a board the VR estimate left inside the carriageway is stood just behind
// the nearest kerb, parallel to it, on the side away from the road.
import assert from "node:assert/strict";
import test from "node:test";
import { kerbsidePlacement, roadKerbs } from "./kerbside.mjs";

// A 20 x 6 m carriageway split into two road parcels (their shared edge is not a kerb) with a footway north of it.
const parcels = [
  { id: "ROAD_W", class: "road", precedence: 3, ring: [[0, 0], [10, 0], [10, 6], [0, 6]], holes: [] },
  { id: "ROAD_E", class: "road", precedence: 3, ring: [[10, 0], [20, 0], [20, 6], [10, 6]], holes: [] },
  { id: "WALK", class: "sidewalk", precedence: 2, ring: [[0, 6], [20, 6], [20, 9], [0, 9]], holes: [] },
];
const kerbs = roadKerbs(parcels);
const close = (actual, expected, eps = 1e-6) => actual.flat().forEach((v, i) => assert.ok(Math.abs(v - expected.flat()[i]) < eps, `${actual} vs ${expected}`));

test("roadKerbs: only road edges that face another surface are kerbs", () => {
  assert.equal(kerbs.isRoad(5, 3), true);
  assert.equal(kerbs.isRoad(5, 7), false);
  assert.ok(kerbs.edges.every(([a, b]) => !(a[0] === 10 && b[0] === 10)), "the joint between the two road parcels is no kerb");
  assert.ok(kerbs.edges.some(([a, b]) => a[1] === 6 && b[1] === 6), "the road-footway boundary is a kerb");
});

test("a board standing in the road moves behind the nearest kerb, parallel to it, keeping its length and centre along it", () => {
  // 4 m board, slightly skewed, centred 1.5 m inside the road near the north kerb
  const placed = kerbsidePlacement({ type: "LineString", coordinates: [[4, 4.3], [8, 4.7]] }, kerbs, { setbackM: 0.3 });
  assert.equal(placed.status, "moved");
  const [a, b] = placed.geometry.coordinates;
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - Math.hypot(4, 0.4)) < 1e-9, "length kept");
  close([a[1], b[1]], [6.3, 6.3]);
  close([(a[0] + b[0]) / 2], [6]);
  assert.ok(b[0] > a[0], "reading direction kept");
  assert.ok(placed.shiftM > 1.4 && placed.shiftM < 2);
});

test("a board that only crosses the kerb is still pulled fully off the road", () => {
  const placed = kerbsidePlacement({ type: "LineString", coordinates: [[12, 5.5], [12, 7]] }, kerbs, { setbackM: 0.3 });
  assert.equal(placed.status, "moved");
  placed.geometry.coordinates.forEach(([x, y]) => assert.equal(kerbs.isRoad(x, y), false));
});

test("a board already off the road is left alone", () => {
  assert.equal(kerbsidePlacement({ type: "LineString", coordinates: [[2, 7], [6, 7]] }, kerbs).status, "clear");
});

test("a board deeper than maxShiftM is reported, not moved", () => {
  const wide = roadKerbs([{ id: "R", class: "road", precedence: 3, ring: [[0, 0], [40, 0], [40, 40], [0, 40]], holes: [] }]);
  const placed = kerbsidePlacement({ type: "LineString", coordinates: [[18, 20], [22, 20]] }, wide, { maxShiftM: 5 });
  assert.equal(placed.status, "too-deep");
  assert.ok(placed.depthM > 15);
});
