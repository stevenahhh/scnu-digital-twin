import assert from "node:assert/strict";
import test from "node:test";
import { D4_ROOF_SCENARIO_FIXTURE } from "../domain/fixtures/d4RoofScenarioFixture.mjs";
import { addArray, clearArrays, createRoofEditorState, deleteSelectedArray, moveSelectedArray, placeNextArray, summarizeLayout, undoLatestEdit, updateSelectedArray } from "./roofEditorState.mjs";

const fixture = () => structuredClone(D4_ROOF_SCENARIO_FIXTURE);

test("add, select, rotate, tilt, resize, orient, drag, delete, and one-step undo", () => {
  let state = createRoofEditorState(fixture());
  const original = structuredClone(state.committedArrays);
  state = addArray(state);
  assert.equal(state.committedArrays.length, 2);
  assert.equal(state.selectedArrayId, "D4-array-2");
  state = updateSelectedArray(state, { azimuthDeg: 90, tiltDeg: 20, rows: 1, columns: 3, orientation: "portrait" });
  assert.deepEqual(Object.fromEntries(["azimuthDeg", "tiltDeg", "rows", "columns", "orientation"].map((key) => [key, state.committedArrays[1][key]])), { azimuthDeg: 90, tiltDeg: 20, rows: 1, columns: 3, orientation: "portrait" });
  state = moveSelectedArray(state, { xMeters: 8, yMeters: 60.65 });
  assert.deepEqual(state.committedArrays[1].originMeters, { xMeters: 8, yMeters: 60.65 });
  assert.equal(state.committedArrays[1].roofZoneId, "D4-roof-north-bottom-cement");
  state = deleteSelectedArray(state);
  assert.equal(state.committedArrays.length, 1);
  state = undoLatestEdit(state);
  assert.equal(state.committedArrays.length, 2);
  assert.deepEqual(createRoofEditorState(fixture()).committedArrays, original);
});

test("invalid previews are Korean, red-state eligible, and never committed", () => {
  const state = createRoofEditorState(fixture());
  const before = structuredClone(state.committedArrays);
  const invalid = moveSelectedArray(state, { xMeters: 0.1, yMeters: 22 });
  assert.deepEqual(invalid.committedArrays, before);
  assert.notDeepEqual(invalid.previewArrays, before);
  assert.equal(invalid.canSave, false);
  assert.equal(invalid.violations[0].code, "ROOF_EDGE_MARGIN");
  assert.match(invalid.violations[0].messageKo, /옥상/);
});

test("new array IDs remain unique after deleting a non-final array", () => {
  let state = addArray(createRoofEditorState(fixture()));
  state = deleteSelectedArray({ ...state, selectedArrayId: "D4-array-south-2x8" });
  state = addArray(state);
  assert.deepEqual(state.committedArrays.map((item) => item.id), ["D4-array-2", "D4-array-3"]);
});

test("new array IDs use the edited building prefix", () => {
  const document = fixture();
  document.roofs[0].buildingId = "D3";
  document.scenarios[0].id = "D3-scenario-campus-baseline";
  document.scenarios[0].arrays[0].id = "D3-array-baseline";
  document.scenarios[0].arrays[0].scenarioId = document.scenarios[0].id;
  assert.equal(addArray(createRoofEditorState(document)).selectedArrayId, "D3-array-2");
});

test("summary reports module count, panel area, and capacity", () => {
  assert.deepEqual(summarizeLayout(createRoofEditorState(fixture())), { arrayCount: 1, moduleCount: 4, areaSquareMeters: 8.82, capacityKwp: 1.764 });
});

test("malformed document fails explicitly instead of creating stale state", () => {
  assert.throws(() => createRoofEditorState({ scenarios: [] }), /옥상 편집기 데이터/);
});

test("auto placement clears the layout, then adds valid arrays one at a time until no slot is left", () => {
  const original = createRoofEditorState(fixture());
  let state = clearArrays(original);
  assert.deepEqual(state.committedArrays, []);
  assert.equal(state.canSave, false);
  const counts = [];
  for (let next = placeNextArray(state); next; next = placeNextArray(state)) {
    state = next;
    counts.push(state.committedArrays.length);
    assert.deepEqual(state.violations, []);
  }
  assert.ok(counts.length >= 2, "at least two arrays fit on the D4 roof");
  assert.deepEqual(counts, counts.map((_, index) => index + 1));
  assert.equal(state.canSave, true);
  assert.equal(placeNextArray(state), null);
  // one undo goes back to the layout from before the auto placement
  assert.deepEqual(undoLatestEdit(state).committedArrays, original.committedArrays);
});
