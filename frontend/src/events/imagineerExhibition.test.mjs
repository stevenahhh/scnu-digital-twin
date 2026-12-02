import assert from "node:assert/strict";
import test from "node:test";
import { campusEventDay, imagineerExhibition, isImagineerFloor } from "./imagineerExhibition.mjs";

test("the indoor exhibition opens only in the lab wing on the scheduled Seoul dates", () => {
  assert.equal(isImagineerFloor("left", 1, undefined), false);
  const opening = new Date("2026-12-02T00:00:00+09:00");
  const closing = new Date("2026-12-04T00:00:00+09:00");
  assert.equal(isImagineerFloor("left", 1, new Date(+opening - 1)), false);
  for (const date of [opening, new Date(+closing - 1)]) {
    assert.equal(isImagineerFloor("left", 1, date), true);
    assert.equal(isImagineerFloor("right", 1, date), false);
    assert.equal(isImagineerFloor("left", 2, date), false);
  }
  assert.equal(isImagineerFloor("left", 1, closing), false);
});

test("the outdoor notice keeps its Korean calendar dates", () => {
  assert.equal(campusEventDay(new Date("2026-12-01T15:00:00Z")), imagineerExhibition.from);
  assert.equal(campusEventDay(new Date("2026-12-03T14:59:59Z")), imagineerExhibition.until);
});
