import assert from "node:assert/strict";
import test from "node:test";
import { validate } from "./schemas.mjs";

const entry = (node, record = "record 1") => ({
  node,
  gis: { footprintSource: record, pnu: "1215010800100010001" },
  gisCentreTm: [243800, 263700],
  uniCentreScene: [200, -100],
  iou: 0.8,
  curated: false,
});

test("bldNodeMap accepts complete, distinct GIS associations", () => {
  assert.deepEqual(validate("bldNodeMap", { buildings: [entry("BLD_A"), entry("BLD_B", "record 2")] }), { ok: true, errors: [] });
});

test("duplicate GIS associations identify both affected nodes", () => {
  const result = validate("bldNodeMap", { buildings: [entry("BLD_A"), entry("BLD_B")] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.startsWith("BLD_A:") && error.includes("BLD_B")));
  assert.ok(result.errors.some((error) => error.startsWith("BLD_B:") && error.includes("BLD_A")));
});

test("unmatched nodes cannot silently become valid footprints", () => {
  const result = validate("bldNodeMap", { buildings: [{ ...entry("BLD_MISSING"), gis: null }] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.every((error) => error.startsWith("BLD_MISSING:")));
});

test("automatic associations require IoU of at least one half", () => {
  const result = validate("bldNodeMap", { buildings: [{ ...entry("BLD_LOW"), iou: 0.49 }] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.startsWith("BLD_LOW:")));
});

test("duplicate node ids and nonfinite coordinates fail at the data boundary", () => {
  const result = validate("bldNodeMap", { buildings: [entry("BLD_A"), { ...entry("BLD_A", "record 2"), gisCentreTm: [NaN, 1] }] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.every((error) => error.startsWith("BLD_A:")));
});

test("a non-cadastral source requires explicit estimated curation", () => {
  const row = { ...entry("BLD_EST"), gis: { footprintSource: "VR outline", pnu: null }, curated: true, footprintEstimated: true, curationReason: "No cadastral record; existing VR trace." };
  assert.equal(validate("bldNodeMap", { buildings: [row] }).ok, true);
  assert.equal(validate("bldNodeMap", { buildings: [{ ...row, footprintEstimated: false }] }).ok, false);
});

test("two curated opposite halfplanes may partition one cadastral record", () => {
  const rows = [1, -1].map((side) => ({ ...entry(`BLD_${side}`), curated: true, curationReason: "One cadastral building has two source nodes.", partition: { normal: [0.6, 0.8], offset: 360000, side } }));
  assert.equal(validate("bldNodeMap", { buildings: rows }).ok, true);
  assert.equal(validate("bldNodeMap", { buildings: [rows[0], { ...rows[1], partition: rows[0].partition }] }).ok, false);
  assert.equal(validate("bldNodeMap", { buildings: [...rows, { ...rows[0], node: "BLD_THIRD" }] }).ok, false);
});
