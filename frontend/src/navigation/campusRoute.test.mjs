import assert from "node:assert/strict";
import test from "node:test";
import {
  createCampusRouteStore, describeRoute, endpointFromEntry, parseRoute, routeChevrons, routeQuery,
} from "./campusRoute.mjs";

const library = { elementId: "BLD_C1", displayName: "도서관", position: [10, 20, 30] };
const union = { elementId: "BLD_E1", displayName: "학생회관", position: [50, 20, -30] };
const body = { points: [[0, 0], [30, 0], [30, 40]], length_m: 70, walking_minutes: 1, estimated: true, basis: "보행 경로망 기준 추정 경로" };

test("a building becomes a route endpoint only when it has a place on the map", () => {
  assert.deepEqual(endpointFromEntry(library), { elementId: "BLD_C1", name: "도서관", position: [10, 20, 30] });
  assert.equal(endpointFromEntry({ elementId: "BLD_X", displayName: "별관", position: null }), null);
  assert.equal(endpointFromEntry({ elementId: "BLD_X", displayName: null, position: [1, 2, 3] }).name, "BLD_X");
});

test("the query carries both simulation points and the building ids", () => {
  assert.equal(
    routeQuery({ elementId: "BLD_C1", x: 1.234, z: -5 }, { elementId: "BLD_E1", x: 9, z: 8.5 }),
    "/api/simulation/route?from_x=1.23&from_z=-5&to_x=9&to_z=8.5&from_id=BLD_C1&to_id=BLD_E1",
  );
});

test("a route response is kept only when its geometry is usable", () => {
  assert.deepEqual(parseRoute(body), { points: body.points, lengthM: 70, minutes: 1, basis: body.basis });
  assert.equal(parseRoute({ ...body, points: [[0, 0]] }), null);
  assert.equal(parseRoute({ ...body, points: [[0, "x"], [1, 1]] }), null);
  assert.equal(parseRoute({ ...body, length_m: -1 }), null);
  assert.equal(parseRoute(null), null);
});

test("the summary reads as walking distance and time, marked as an estimate", () => {
  assert.deepEqual(describeRoute({ lengthM: 412.4, minutes: 5 }), { distance: "412 m", duration: "도보 약 5분", estimate: "추정" });
  assert.equal(describeRoute({ lengthM: 1530, minutes: 20 }).distance, "1.5 km");
});

test("chevrons sit at even spacing along the line and point the way to go", () => {
  const marks = routeChevrons([[0, 0], [30, 0], [30, 40]], { spacing: 10, start: 5 });
  assert.deepEqual(marks.map((mark) => [mark.x, mark.z]), [[5, 0], [15, 0], [25, 0], [30, 5], [30, 15], [30, 25], [30, 35]]);
  assert.equal(marks[0].angle, Math.PI / 2);
  assert.equal(marks.at(-1).angle, 0);
  assert.deepEqual(routeChevrons([[0, 0]], { spacing: 10 }), []);
});

test("the store asks once per endpoint pair and ignores answers for an older pair", () => {
  const store = createCampusRouteStore();
  const seen = [];
  store.subscribe(() => seen.push(store.getState().status));
  store.setEndpoint("from", endpointFromEntry(library));
  assert.equal(store.getState().requestKey, null);
  store.setEndpoint("to", endpointFromEntry(union));
  assert.equal(store.getState().requestKey, "BLD_C1>BLD_E1");
  store.begin("BLD_C1>BLD_E1");
  store.swap();
  assert.equal(store.getState().requestKey, "BLD_E1>BLD_C1");
  store.resolve("BLD_C1>BLD_E1", parseRoute(body));
  assert.equal(store.getState().route, null);
  store.begin("BLD_E1>BLD_C1");
  store.resolve("BLD_E1>BLD_C1", parseRoute(body));
  assert.equal(store.getState().status, "ready");
  assert.equal(store.getState().route.lengthM, 70);
  store.fail("BLD_C1>BLD_E1", "늦은 실패");
  assert.equal(store.getState().error, null);
  store.clear();
  assert.deepEqual([store.getState().from, store.getState().to, store.getState().route], [null, null, null]);
  assert.ok(seen.includes("loading"));
});

test("picking the same building on both ends never asks the server", () => {
  const store = createCampusRouteStore();
  store.setEndpoint("from", endpointFromEntry(library));
  store.setEndpoint("to", endpointFromEntry(library));
  assert.equal(store.getState().requestKey, null);
  assert.equal(store.getState().status, "same");
});
