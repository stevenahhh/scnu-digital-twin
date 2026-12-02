import assert from "node:assert/strict";
import test from "node:test";
import { DOCK_MIN_HEIGHT_PX, dockHeightBounds, resizeDockHeight } from "./dockResize.mjs";

test("dragging the top edge up grows the dock and down shrinks it, inside its bounds", () => {
  const bounds = { min: 240, max: 700 };
  assert.equal(resizeDockHeight(400, 500, 380, bounds), 520);
  assert.equal(resizeDockHeight(400, 500, 620, bounds), 280);
  assert.equal(resizeDockHeight(400, 500, 0, bounds), 700);
  assert.equal(resizeDockHeight(400, 500, 900, bounds), 240);
});

test("the dock may grow up to the space above its bottom edge minus the HUD bar, never below its minimum", () => {
  assert.deepEqual(dockHeightBounds({ viewportHeight: 900, bottomPx: 20 }), { min: DOCK_MIN_HEIGHT_PX, max: 900 - 20 - 72 });
  assert.equal(dockHeightBounds({ viewportHeight: 300, bottomPx: 20 }).max, DOCK_MIN_HEIGHT_PX);
});
