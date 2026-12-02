import assert from "node:assert/strict";
import test from "node:test";
import { D4_BUILDING_DATA, D4_ROOMS } from "../utils/d4BuildingData.mjs";
import { d4FloorPlan } from "./d4FloorPlan.mjs";

test("the mirrored D4 wings keep their directory rows on every selectable floor", () => {
  const faculty = D4_BUILDING_DATA.wings.find(wing => wing.id === "right");
  assert.equal(faculty.floors, 6);
  for (const wing of D4_BUILDING_DATA.wings) {
    for (let floor = wing.hasBasement ? 0 : 1; floor <= wing.floors; floor++) {
      const rooms = D4_ROOMS.filter(room => room.wing === wing.id && room.floor === floor);
      const plan = d4FloorPlan(wing.id, floor, rooms);
      assert.equal(plan.upper, floor >= 2);
      assert.equal(plan.terraceWidth > 0, floor > 0);
      assert.equal(plan.liftX > 0, wing.id === "left");
      assert.ok(plan.terraceX * plan.liftX < 0);
      assert.deepEqual(plan.cells.map(cell => cell.room.id), rooms.map(room => room.id));
      for (const { room, width, x, z } of plan.cells) {
        assert.ok(width > 0 && Math.abs(x) + width / 2 <= 8 + 1e-9);
        assert.equal(z < 0, room.row === 0);
      }
    }
  }
});
