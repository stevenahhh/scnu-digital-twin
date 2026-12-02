import assert from "node:assert/strict";
import test from "node:test";
import { createRemoteCommandRegistry } from "./remoteCommands.mjs";
import { ROOF_SCENARIO_ID, SCREEN_COMMAND_KINDS, createScreenCommands, typingFrames } from "./screenCommands.mjs";

function fakeDashboard({ tabs = ["building", "status", "energy", "simulation"], campus = true, roof = true, registry = new Map() } = {}) {
  const calls = [];
  const log = (name) => (...args) => calls.push([name, ...args]);
  return {
    calls,
    dashboard: {
      tabs, isCampus: campus,
      camera: { selectPreset: (preset) => calls.push(["preset", preset.id]), goHome: log("home"), flyToBuilding: log("fly") },
      flow: { exitD4Section: log("exitD4"), closeMicroclimate: log("closeSelection"), selectFromUrl: log("url"), labelRegistry: registry },
      panelState: { reveal: log("reveal") },
      setActiveTab: log("tab"),
      pickBuilding: (entry) => calls.push(["pick", entry.elementId, entry.displayName]),
      openRoofEditor: roof ? log("roof") : undefined,
      closeOverlays: log("closeOverlays"),
      runCommand: (command) => calls.push(["run", command.kind]),
    },
  };
}

test("every screen command kind from the operator contract has a handler", () => {
  const { dashboard } = fakeDashboard();
  assert.deepEqual(Object.keys(createScreenCommands(dashboard)).sort(), [...SCREEN_COMMAND_KINDS].sort());
  assert.deepEqual([...SCREEN_COMMAND_KINDS].sort(), ["building.select", "camera.preset", "energy.rooftop", "panel.tab", "screen.reset"]);
});

test("camera.preset selects a known preset and refuses an unknown one", () => {
  const { dashboard, calls } = fakeDashboard();
  const commands = createScreenCommands(dashboard);
  commands["camera.preset"]({ preset: "library" });
  assert.deepEqual(calls, [["preset", "library"]]);
  assert.throws(() => commands["camera.preset"]({ preset: "nowhere" }), /preset/);
});

test("panel.tab opens only the tabs this screen has, leaving the D4 pane first", () => {
  const student = fakeDashboard({ tabs: ["building", "status"], campus: false });
  const commands = createScreenCommands(student.dashboard);
  commands["panel.tab"]({ tab: "status" });
  assert.deepEqual(student.calls, [["exitD4"], ["tab", "status"], ["reveal"]]);
  assert.throws(() => commands["panel.tab"]({ tab: "energy" }), /tab/);
});

test("building.select picks the building like a search result, or like a shared link when it has no label", () => {
  const entry = { elementId: "BLD_C1", displayName: "중앙도서관" };
  const { dashboard, calls } = fakeDashboard({ registry: new Map([["BLD_C1", entry]]) });
  const commands = createScreenCommands(dashboard);
  commands["building.select"]({ id: "BLD_C1" });
  commands["building.select"]({ id: "BLD_D4" });
  assert.deepEqual(calls, [["pick", "BLD_C1", "중앙도서관"], ["url", "BLD_D4"], ["fly", "BLD_D4"]]);
  assert.throws(() => commands["building.select"]({ id: "RD_1" }), /BLD_/);
  assert.throws(() => commands["building.select"]({}), /BLD_/);
});

test("energy.rooftop opens the D4 roof editor in the energy tab, auto placement as its own request", () => {
  const { dashboard, calls } = fakeDashboard();
  const commands = createScreenCommands(dashboard);
  commands["energy.rooftop"]({ building: "BLD_D4", action: "show" }, { command_id: "c1" });
  commands["energy.rooftop"]({ building: "BLD_D4", action: "auto" }, { command_id: "c2" });
  assert.deepEqual(calls, [
    ["tab", "energy"], ["reveal"], ["roof", { buildingId: "D4", scenarioId: ROOF_SCENARIO_ID, requestKey: "c1", autoPlaceKey: null }],
    ["tab", "energy"], ["reveal"], ["roof", { buildingId: "D4", scenarioId: ROOF_SCENARIO_ID, requestKey: "c2", autoPlaceKey: "c2" }],
  ]);
  assert.throws(() => commands["energy.rooftop"]({ building: "BLD_C1", action: "show" }, { command_id: "c3" }), /BLD_D4/);
  assert.throws(() => commands["energy.rooftop"]({ building: "BLD_D4", action: "save" }, { command_id: "c4" }), /action/);
});

test("energy.rooftop does nothing on a screen without the energy tab", () => {
  const { dashboard, calls } = fakeDashboard({ tabs: ["building", "status"], roof: false });
  createScreenCommands(dashboard)["energy.rooftop"]({ building: "BLD_D4", action: "auto" }, { command_id: "c1" });
  assert.deepEqual(calls, []);
});

test("screen.reset closes the dock and dialogs, then shows the overview on the status tab", () => {
  const { dashboard, calls } = fakeDashboard({ campus: false });
  createScreenCommands(dashboard)["screen.reset"]({});
  assert.deepEqual(calls, [["run", "assistant.close"], ["closeOverlays"], ["exitD4"], ["closeSelection"], ["home"], ["tab", "status"], ["reveal"]]);
});

test("the handlers plug into the command registry, and a bad argument fails only that command", () => {
  const { dashboard, calls } = fakeDashboard();
  const registry = createRemoteCommandRegistry();
  for (const [kind, handler] of Object.entries(createScreenCommands(dashboard))) registry.register(kind, handler);
  assert.equal(registry.run({ kind: "camera.preset", args: { preset: "nowhere" } }).ok, false);
  assert.deepEqual(registry.run({ kind: "camera.preset", args: { preset: "overview" } }), { ok: true });
  assert.deepEqual(calls, [["preset", "overview"]]);
});

test("typingFrames reveals the question in growing prefixes that end with the whole text", () => {
  assert.deepEqual(typingFrames("날씨"), ["날", "날씨"]);
  const long = "가".repeat(100);
  const frames = typingFrames(long, 20);
  assert.equal(frames.length, 20);
  assert.equal(frames.at(-1), long);
  assert.ok(frames.every((frame, index) => index === 0 || frame.length > frames[index - 1].length));
  assert.deepEqual(typingFrames(""), []);
});
