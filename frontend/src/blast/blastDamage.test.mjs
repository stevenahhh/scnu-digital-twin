import assert from "node:assert/strict";
import test from "node:test";
import {
  blastDamage, collapsePose, craterProfile, damageStage, distanceToFootprint, nextHealth,
} from "./blastDamage.mjs";

test("damage is total near ground zero and fades to nothing past the blast radius", () => {
  assert.equal(blastDamage(0, 100), 1);
  assert.equal(blastDamage(30, 100), 1);
  assert.equal(blastDamage(125, 100), 0);
  assert.equal(blastDamage(500, 100), 0);
  let previous = 1;
  for (let distance = 0; distance <= 130; distance += 5) {
    const damage = blastDamage(distance, 100);
    assert.ok(damage <= previous + 1e-12 && damage >= 0, `${distance}`);
    previous = damage;
  }
});

test("health only goes down and stops at zero", () => {
  assert.equal(nextHealth(1, 0.3), 0.7);
  assert.equal(nextHealth(0.2, 0.9), 0);
  assert.equal(nextHealth(0.5, 0), 0.5);
});

test("damage stages follow the remaining health", () => {
  assert.equal(damageStage(1), "intact");
  assert.equal(damageStage(0.9), "scorched");
  assert.equal(damageStage(0.6), "damaged");
  assert.equal(damageStage(0.2), "collapsed");
  assert.equal(damageStage(0), "collapsed");
});

test("a collapsed building is flattened far more than a damaged one", () => {
  assert.deepEqual(collapsePose("intact"), { scaleY: 1, tiltDeg: 0 });
  const damaged = collapsePose("damaged");
  const collapsed = collapsePose("collapsed");
  assert.ok(damaged.scaleY < 1 && damaged.tiltDeg > 0);
  assert.ok(collapsed.scaleY < 0.2 && collapsed.scaleY < damaged.scaleY);
});

test("the crater bowl is deepest at the centre, meets the ground at its edge and leaves a raised rim", () => {
  const crater = { radius: 10, depth: 4 };
  assert.equal(craterProfile(0, crater), -4);
  assert.ok(Math.abs(craterProfile(10, crater)) < 1e-9);
  const rim = craterProfile(12, crater);
  assert.ok(rim > 0 && rim < 4);
  assert.equal(craterProfile(crater.radius * 1.6, crater), 0);
  assert.equal(craterProfile(100, crater), 0);
  for (let r = 0; r < 16; r += 0.25) {
    assert.ok(Math.abs(craterProfile(r + 0.01, crater) - craterProfile(r, crater)) < 0.2, `jump at ${r}`);
  }
});

test("distance to a footprint is zero inside it and measured to the nearest edge outside", () => {
  const box = { minX: 0, maxX: 10, minZ: 0, maxZ: 20 };
  assert.equal(distanceToFootprint(5, 5, box), 0);
  assert.equal(distanceToFootprint(13, 5, box), 3);
  assert.equal(distanceToFootprint(13, 24, box), 5);
});
