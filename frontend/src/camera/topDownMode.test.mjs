import assert from "node:assert/strict";
import test from "node:test";
import {
  CAMPUS_TOP_DOWN, TOP_DOWN_POLAR, createTopDownModeStore, freeCameraKeyLabel, isFreeCameraKey, isMacPlatform, polarLimits, topDownHeight, topDownView,
} from "./topDownMode.mjs";

test("the mode stays on while any reason still holds it", () => {
  const store = createTopDownModeStore();
  store.enter("panel");
  store.enter("confirm");
  store.exit("confirm");
  assert.equal(store.getState().active, true);
  store.exit("panel");
  assert.equal(store.getState().active, false);
});

test("free camera exists only inside the mode and ends with it", () => {
  const store = createTopDownModeStore();
  store.setFree(true);
  assert.equal(store.getState().free, false);
  store.enter("panel");
  store.setFree(true);
  assert.equal(store.getState().free, true);
  store.exit("panel");
  assert.equal(store.getState().free, false);
});

test("subscribers hear every change and nothing when the state does not move", () => {
  const store = createTopDownModeStore();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.enter("panel");
  store.enter("panel");
  store.exit("other");
  assert.equal(calls, 1);
});

test("the locked mode pins the camera straight down; free camera reaches from straight down to the usual tilt", () => {
  const defaults = { minPolarAngle: 0.5, maxPolarAngle: 1.4 };
  assert.deepEqual(polarLimits({ active: true, free: false }, defaults), { minPolarAngle: 0, maxPolarAngle: TOP_DOWN_POLAR });
  assert.deepEqual(polarLimits({ active: true, free: true }, defaults), { minPolarAngle: 0, maxPolarAngle: 1.4 });
  assert.deepEqual(polarLimits({ active: false, free: false }, defaults), defaults);
});

test("the lock waits for the flight to the top-down view so the camera does not snap", () => {
  const store = createTopDownModeStore();
  store.enter("panel");
  assert.equal(store.getState().settled, false);
  // while it flies to the top-down view the camera may pass straight up, so nothing clamps it on the way
  assert.deepEqual(polarLimits(store.getState(), { minPolarAngle: 0.5, maxPolarAngle: 1.4 }), { minPolarAngle: 0, maxPolarAngle: 1.4 });
  store.settle();
  assert.equal(polarLimits(store.getState(), {}).maxPolarAngle, TOP_DOWN_POLAR);
  store.setFree(true);
  store.setFree(false);
  assert.equal(store.getState().settled, false);
});

test("the top-down view hangs the camera straight above its target", () => {
  const view = topDownView([10, 24, -5], 300);
  assert.deepEqual(view.target, [10, 24, -5]);
  assert.deepEqual(view.position.slice(0, 2), [10, 324]);
  assert.ok(view.position[2] !== -5 && Math.abs(view.position[2] + 5) < 0.1);
});

test("a road area is framed only a little closer than the whole campus, within limits", () => {
  assert.equal(topDownHeight(10), 220);
  assert.equal(topDownHeight(100), 250);
  assert.equal(topDownHeight(1000), 360);
  assert.ok(topDownHeight(1000) < CAMPUS_TOP_DOWN.height);
});

test("Command or Alt frees the camera on a Mac and Alt elsewhere", () => {
  assert.equal(isFreeCameraKey({ key: "Meta" }, true), true);
  assert.equal(isFreeCameraKey({ key: "Alt" }, true), true);
  assert.equal(isFreeCameraKey({ key: "Shift" }, true), false);
  assert.equal(isFreeCameraKey({ key: "Alt" }, false), true);
  assert.equal(isFreeCameraKey({ key: "Meta" }, false), false);
  assert.equal(freeCameraKeyLabel(true), "⌘ Command");
  assert.equal(freeCameraKeyLabel(false), "Alt");
  assert.equal(isMacPlatform({ userAgentData: { platform: "" }, platform: "MacIntel" }), true);
  assert.equal(isMacPlatform({ userAgentData: { platform: "macOS" }, platform: "MacIntel" }), true);
  assert.equal(isMacPlatform({ userAgentData: { platform: "Windows" }, platform: "Win32" }), false);
});
