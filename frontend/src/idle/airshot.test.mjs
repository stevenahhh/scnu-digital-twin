import assert from "node:assert/strict";
import test from "node:test";
import { AIRSHOT_LAP_MS, AIRSHOT_ORBIT, IDLE_TIMEOUT_MS, airshotView, createIdleTimer } from "./airshot.mjs";

const close = (actual, expected) => {
  for (const [index, value] of actual.entries()) assert.ok(Math.abs(value - expected[index]) < 1e-6, `${actual} != ${expected}`);
};

test("the idle airshot starts after five minutes without input", () => {
  assert.equal(IDLE_TIMEOUT_MS, 300_000);
});

test("the drone orbit loops seamlessly: one lap later the camera is back on the same view", () => {
  for (const at of [0, 7_500, 33_000, 91_234]) {
    const first = airshotView(at);
    const next = airshotView(at + AIRSHOT_LAP_MS);
    close(next.position, first.position);
    close(next.target, first.target);
  }
});

test("the drone circles the campus centre from above, always looking at it", () => {
  const [cx, cy, cz] = AIRSHOT_ORBIT.center;
  const angles = new Set();
  for (let step = 0; step < 24; step += 1) {
    const { position: [x, y, z], target } = airshotView((AIRSHOT_LAP_MS * step) / 24);
    assert.deepEqual(target, [cx, cy, cz]);
    const ground = Math.hypot(x - cx, z - cz);
    assert.ok(ground >= AIRSHOT_ORBIT.radius - AIRSHOT_ORBIT.radiusSwing - 1e-9 && ground <= AIRSHOT_ORBIT.radius + AIRSHOT_ORBIT.radiusSwing + 1e-9);
    assert.ok(y - cy >= AIRSHOT_ORBIT.height - AIRSHOT_ORBIT.heightSwing - 1e-9, "the drone stays high above the roofs");
    angles.add(Math.round((Math.atan2(x - cx, z - cz) * 180) / Math.PI));
  }
  assert.equal(angles.size, 24, "every sample is a different heading: the camera goes all the way round");
});

test("the idle timer fires once after the timeout, and every poke restarts the wait", () => {
  const timers = new Map();
  let nextId = 0;
  let fired = 0;
  const idle = createIdleTimer({
    timeoutMs: 1000,
    onIdle: () => { fired += 1; },
    schedule: (callback, ms) => { timers.set(++nextId, { callback, ms }); return nextId; },
    cancel: (id) => timers.delete(id),
  });
  idle.poke();
  idle.poke();
  assert.equal(timers.size, 1, "a poke replaces the pending wait");
  const [[, pending]] = timers;
  assert.equal(pending.ms, 1000);
  timers.clear();
  pending.callback();
  assert.equal(fired, 1);
  idle.poke();
  assert.equal(timers.size, 1);
  idle.stop();
  assert.equal(timers.size, 0, "stop cancels the pending wait");
  assert.equal(fired, 1);
});
