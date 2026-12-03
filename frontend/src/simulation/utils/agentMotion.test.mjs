import assert from "node:assert/strict";
import test from "node:test";
import { createAgentMotion } from "./agentMotion.mjs";

const snapshot = (...entities) => new Map(entities.map((entity) => [entity.id, entity]));
const car = (id, x, heading = 90) => ({ id, type: "car", x, y: 0, z: 0, heading, speed: 10 });

test("agents glide between ticks one second apart, snap on teleports and keep spawns at their first pose", () => {
  const motion = createAgentMotion({ initialIntervalMs: 1000 });
  motion.push(snapshot(car("a", 0, 350), car("jump", 0)), 0);
  motion.push(snapshot(car("a", 10, 10), car("jump", 500), car("new", 42)), 1000);
  const delay = motion.delayMs();
  assert.ok(delay > 1000 && delay < 1500, `buffer of about one tick, got ${delay}`);

  const at = (now) => Object.fromEntries(motion.sample(now).map((entity) => [entity.id, entity]));
  const quarter = at(delay + 250);
  const half = at(delay + 500);
  assert.equal(quarter.a.x, 2.5);
  assert.equal(half.a.x, 5);
  assert.equal(half.a.heading, 360, "heading turns 20 degrees through north, not 340 degrees back");
  assert.equal(half.a.type, "car", "non-pose fields come from the newer tick");
  assert.equal(half.jump.x, 500, "a jump beyond the snap distance is not swept across the map");
  assert.equal(half.new.x, 42, "a spawned agent appears at its first pose");

  // Past the newest tick motion continues briefly along the last step, then holds.
  assert.ok(at(delay + 1100).a.x > 10);
  assert.equal(at(delay + 5000).a.x, at(delay + 9000).a.x);
});
