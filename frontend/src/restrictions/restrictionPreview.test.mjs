import assert from "node:assert/strict";
import test from "node:test";
import { previewRoads, segmentsBounds } from "./restrictionPreview.mjs";

const road = (id) => ({ tool: "restriction_create", args: { target_type: "road", target_id: id }, summary_ko: `${id} · 공사` });

test("only proposed road closures are previewed, in the order they were proposed", () => {
  const confirm = {
    items: [road("RD_057"), { tool: "restriction_create", args: { target_type: "building", target_id: "BLD_C1" }, summary_ko: "C1" },
      road("RD_058"), { tool: "simulation_control", args: { action: "pause" }, summary_ko: "pause" }],
  };
  assert.deepEqual(previewRoads(confirm), [{ targetId: "RD_057", summary: "RD_057 · 공사" }, { targetId: "RD_058", summary: "RD_058 · 공사" }]);
});

test("a confirmation from an older harness without items still previews its one road", () => {
  assert.deepEqual(previewRoads({ tool: "restriction_create", args: { target_type: "road", target_id: "RD_001" }, summary_ko: "RD_001" }),
    [{ targetId: "RD_001", summary: "RD_001" }]);
  assert.deepEqual(previewRoads(null), []);
  assert.deepEqual(previewRoads({ tool: "restriction_remove", args: { restriction_id: "RST_0001" } }), []);
});

test("the bounds of every segment give one centre and the larger side", () => {
  const bounds = segmentsBounds([[[0, 0], [10, 0]], [[10, 0], [10, 20]]], ([x, z]) => [x * 2, z]);
  assert.deepEqual(bounds, { center: [10, 10], extent: 20 });
  assert.equal(segmentsBounds([], (point) => point), null);
});
