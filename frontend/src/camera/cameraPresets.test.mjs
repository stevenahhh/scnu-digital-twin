import assert from "node:assert/strict";
import test from "node:test";
import {
  CAMERA_PRESETS,
  D4_CAMERA_OFFSET,
  D4_PRESET_ID,
  OVERVIEW_PRESET_ID,
  FLY_MAX_DURATION_MS,
  FLY_MIN_DURATION_MS,
  easeInOutCubic,
  findCameraPreset,
  flightDuration,
  focusViewFrom,
  orbitLerpView,
  nextPresetId,
  resolveCameraPreset,
} from "./cameraPresets.mjs";

const D4_BOUNDS = { min: [-232, 10, -126], max: [-197, 28, -61] };

test("E2 search aims at the mounted work bay and falls back to the hall when the layer is absent", () => {
  const hall = { min: [0, 0, 0], max: [40, 16, 20] };
  const worker = { min: [42, 3, 22], max: [44, 5, 24] };
  for (const name of ["BLD_E2", "BLD_SCNU_E2"]) {
    const preset = { id: `building:${name}`, focus: [name], offset: D4_CAMERA_OFFSET };
    assert.deepEqual(resolveCameraPreset(preset, { boundsOf: key => key === "E2_Builder" ? worker : hall }).target, [43, 4, 23]);
    assert.deepEqual(resolveCameraPreset(preset, { boundsOf: key => key === name ? hall : null }).target, [20, 8, 10]);
  }
});

test("preset list starts with the overview and every entry has a unique id, title and fixed view", () => {
  assert.equal(CAMERA_PRESETS[0].id, OVERVIEW_PRESET_ID);
  assert.deepEqual(CAMERA_PRESETS[0].position, [0, 260, 260]);
  assert.deepEqual(CAMERA_PRESETS[0].target, [0, 0, 0]);
  const ids = CAMERA_PRESETS.map((preset) => preset.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const preset of CAMERA_PRESETS) {
    assert.ok(preset.title.length > 0, `${preset.id} has a title`);
    assert.equal(preset.position.length, 3, `${preset.id} fixed position`);
    assert.equal(preset.target.length, 3, `${preset.id} fixed target`);
  }
  assert.deepEqual(findCameraPreset(D4_PRESET_ID).offset, [60, 50, 60]);
  assert.deepEqual(findCameraPreset(D4_PRESET_ID).focus, ["BLD_D4"]);
});

test("the D4 preset frames anchor + (60, 50, 60) from the live BLD_D4 bounds", () => {
  const view = resolveCameraPreset(findCameraPreset(D4_PRESET_ID), { boundsOf: (name) => (name === "BLD_D4" ? D4_BOUNDS : null) });
  assert.deepEqual(view.target, [-214.5, 19, -93.5]);
  assert.deepEqual(view.position, [-214.5 + D4_CAMERA_OFFSET[0], 19 + D4_CAMERA_OFFSET[1], -93.5 + D4_CAMERA_OFFSET[2]]);
});

test("cluster presets use the union of the buildings that resolve and fall back to fixed coordinates", () => {
  const engineering = findCameraPreset("engineering");
  const boxes = {
    BLD_D3: { min: [-180, 8, -90], max: [-140, 20, -50] },
    BLD_D4: D4_BOUNDS,
  };
  const partial = resolveCameraPreset(engineering, { boundsOf: (name) => boxes[name] ?? null });
  assert.deepEqual(partial.target, [(-232 - 140) / 2, (8 + 28) / 2, (-126 - 50) / 2]);
  assert.deepEqual(partial.position, partial.target.map((value, axis) => value + engineering.offset[axis]));

  const fallback = resolveCameraPreset(engineering, { boundsOf: () => null });
  assert.deepEqual(fallback.position, engineering.position);
  assert.deepEqual(fallback.target, engineering.target);
  assert.notEqual(fallback.position, engineering.position, "fallback returns copies");
});

test("ground-relative presets lift both camera and target by the terrain height", () => {
  const gate = findCameraPreset("gate");
  const lifted = resolveCameraPreset(gate, { groundAt: (x, z) => (x === gate.target[0] && z === gate.target[2] ? 14.5 : null) });
  assert.deepEqual(lifted.target, [gate.target[0], gate.target[1] + 14.5, gate.target[2]]);
  assert.deepEqual(lifted.position, [gate.position[0], gate.position[1] + 14.5, gate.position[2]]);
  assert.deepEqual(resolveCameraPreset(gate, { groundAt: () => null }).position, gate.position);
  assert.deepEqual(resolveCameraPreset(gate).position, gate.position);
});

test("the tour cycles through presets in order and wraps", () => {
  const ids = CAMERA_PRESETS.map((preset) => preset.id);
  assert.equal(nextPresetId(ids[0]), ids[1]);
  assert.equal(nextPresetId(ids.at(-1)), ids[0]);
  assert.equal(nextPresetId(null), ids[0]);
  assert.equal(nextPresetId("missing"), ids[0]);
  assert.equal(nextPresetId("x", []), null);
});

test("cubic in-out easing is clamped, symmetric and gentle at both ends", () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.equal(easeInOutCubic(-1), 0);
  assert.equal(easeInOutCubic(2), 1);
  assert.ok(easeInOutCubic(0.1) < 0.01);
  assert.ok(Math.abs(easeInOutCubic(0.25) + easeInOutCubic(0.75) - 1) < 1e-12);
});

const close = (a, b, eps = 1e-6) => a.every((value, i) => Math.abs(value - b[i]) < eps);
const orbit = (view) => {
  const offset = view.position.map((value, axis) => value - view.target[axis]);
  const radius = Math.hypot(...offset);
  return { radius, polar: Math.acos(offset[1] / radius), azimuth: Math.atan2(offset[0], offset[2]) };
};

test("a flight orbits its moving target: distance changes evenly in scale, tilt and heading turn the short way", () => {
  const from = { position: [0, 100, 100], target: [0, 0, 0] };
  const to = { position: [20, 400, 0], target: [20, 0, -400] };
  const mid = orbitLerpView(from, to, 0.5);
  assert.ok(close(mid.target, [10, 0, -200]));
  const { radius, polar } = orbit(mid);
  assert.ok(Math.abs(radius - Math.sqrt(orbit(from).radius * orbit(to).radius)) < 1e-6);
  assert.ok(Math.abs(polar - (orbit(from).polar + orbit(to).polar) / 2) < 1e-6);
  assert.deepEqual(orbitLerpView(from, to, 1), to);
  assert.ok(close(orbitLerpView(from, to, 0).position, from.position));
  const west = { position: [-10, 10, -1], target: [0, 0, 0] };
  const westOther = { position: [-10, 10, 1], target: [0, 0, 0] };
  assert.ok(orbitLerpView(west, westOther, 0.5).position[0] < -9, "crossing behind the target goes the short way round");
});

test("flying to a straight-down view keeps the heading so the picture does not spin on arrival", () => {
  const from = { position: [100, 100, 0], target: [0, 0, 0] };
  const down = { position: [0, 300, 0.03], target: [0, 0, 0] };
  const end = orbitLerpView(from, down, 1);
  assert.ok(Math.abs(end.position[1] - 300) < 1e-3);
  assert.ok(end.position[0] > 0 && Math.abs(end.position[2]) < 1e-6, "the camera stays on the side it came from");
});

test("a flight from a camera sitting on its target falls back to a straight line", () => {
  const from = { position: [0, 0, 0], target: [0, 0, 0] };
  const to = { position: [100, 200, 300], target: [10, 20, 30] };
  assert.ok(close(orbitLerpView(from, to, 0.5).position, [50, 100, 150]));
});

test("longer flights take longer, within limits", () => {
  const here = { position: [0, 100, 100], target: [0, 0, 0] };
  assert.equal(flightDuration(here, here), FLY_MIN_DURATION_MS);
  const far = { position: [600, 100, 100], target: [600, 0, 0] };
  assert.equal(flightDuration(here, far), FLY_MAX_DURATION_MS);
  const near = { position: [80, 100, 100], target: [80, 0, 0] };
  const middle = flightDuration(here, near);
  assert.ok(middle > FLY_MIN_DURATION_MS && middle < FLY_MAX_DURATION_MS);
});

test("focus view keeps the D4 distance and approaches from the side the camera is on", () => {
  const horizontal = Math.hypot(D4_CAMERA_OFFSET[0], D4_CAMERA_OFFSET[2]);
  const view = focusViewFrom({ position: [-500, 300, 0] }, [10, 5, 20]);
  assert.deepEqual(view.target, [10, 5, 20]);
  assert.ok(Math.abs(view.position[1] - (5 + D4_CAMERA_OFFSET[1])) < 1e-9);
  assert.ok(Math.abs(Math.hypot(view.position[0] - 10, view.position[2] - 20) - horizontal) < 1e-9);
  // 카메라가 -x 쪽에 있으므로 -x 쪽에서 다가간다(고정 방위 +x+z가 아니다).
  assert.ok(view.position[0] < 10);
  // 카메라가 목표 바로 위거나 자세를 모르면 D4 시점의 방위를 쓴다.
  assert.deepEqual(focusViewFrom(null, [0, 0, 0]).position, [...D4_CAMERA_OFFSET]);
});
