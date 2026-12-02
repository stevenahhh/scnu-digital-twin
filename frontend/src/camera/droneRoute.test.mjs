import assert from "node:assert/strict";
import test from "node:test";
import { createDroneRoute, DRONE_IDLE_MS, DRONE_PERIOD_SECONDS } from "./droneRoute.mjs";

const distance = (a, b) => Math.hypot(...a.map((value, i) => value - b[i]));

test("joining from the opposite heading never reverses the orbit midway", () => {
  const view = createDroneRoute({ position: [-55.91929, 100, -82.903757], target: [0, 0, 0] });
  for (let frame = 1; frame < 1800; frame++) {
    assert.ok(distance(view(frame / 60).position, view((frame - 1) / 60).position) < 2);
  }
});

test("the drone starts at the live camera, climbs out of a close-up and joins a closed flight", () => {
  const from = { position: [-197, 24, -84], target: [-199, 23, -86] };
  const view = createDroneRoute(from);
  assert.equal(DRONE_IDLE_MS, 60000);
  assert.deepEqual(view(0), from);
  assert.deepEqual(view(2).target, from.target);
  assert.ok(view(2).position[1] > from.position[1]);
  const start = 90;
  for (const part of ["target", "position"]) {
    assert.ok(distance(view(start)[part], view(start + DRONE_PERIOD_SECONDS)[part]) < 1e-6);
  }
  let previous = view(0);
  const targets = [];
  for (let t = .1; t <= start + DRONE_PERIOD_SECONDS; t += .1) {
    const current = view(t);
    assert.ok(distance(current.position, previous.position) < 4, "no camera jump at a join");
    if (t > start) {
      assert.ok(current.position[1] > current.target[1] + 50);
      targets.push(current.target);
    }
    previous = current;
  }
  for (const target of [[112,18,60], [211,16,40], [53,29,119], [-59,28,42],
    [-214,47,-93], [110,22,-93], [-55,30,-91]]) {
    assert.ok(targets.some(p => distance(p, target) < 3), "passes each campus landmark");
  }
});
