import assert from "node:assert/strict";
import test from "node:test";
import { CAMERA_PRESETS } from "../../camera/cameraPresets.mjs";
import { checkSummary, formSummary, linkBlockReason, linkSummary, sendSummary, summarizeCheck } from "./operatorLink.mjs";
import {
  ASSISTANT_TEXT_MAX,
  OPERATOR_BUILDINGS,
  OPERATOR_CAMERA_PRESETS,
  OPERATOR_TABS,
  assistantAsk,
  buildingSelect,
  cameraPreset,
  energyRooftop,
  panelTab,
  screenIdle,
  screenReset,
} from "./operatorCommands.mjs";

test("link summaries name the state, the viewer count and the reason a button is off", () => {
  assert.equal(linkSummary({ state: "checking" }), "공인 서버 확인 중");
  assert.equal(linkSummary({ state: "error", error: "서버에 연결할 수 없습니다" }), "서버에 연결할 수 없습니다");
  assert.equal(linkSummary({ state: "ok", viewers: 3 }), "공인 서버 연결됨 · 열린 화면 3개");
  assert.equal(linkBlockReason({ state: "ok", viewers: 0 }), null);
  assert.equal(linkBlockReason({ state: "checking" }), "공인 서버 연결을 확인하는 중입니다");
  assert.equal(linkBlockReason({ state: "error" }), "공인 서버에 연결되어 있지 않습니다");
});

test("a link check counts only the acks of its own ping and averages their round trip", () => {
  const status = { last_ping: { ping_id: "p1", acks: [{ rtt_ms: 10 }, { rtt_ms: 21 }] } };
  assert.deepEqual(summarizeCheck({ ping_id: "p1", viewers: 3 }, status), { pending: false, sent: 3, acked: 2, average: 16 });
  assert.deepEqual(summarizeCheck({ ping_id: "p2", viewers: 3 }, status), { pending: false, sent: 3, acked: 0, average: null });
  assert.deepEqual(summarizeCheck({ ping_id: "p1", viewers: 1 }, null), { pending: false, sent: 1, acked: 0, average: null });
  assert.equal(checkSummary(null), null);
  assert.equal(checkSummary({ pending: true }), "연결 확인 중");
  assert.equal(checkSummary({ failed: true }), "연결 확인 실패");
  assert.equal(checkSummary({ sent: 0, acked: 0, average: null }), "열린 화면이 없습니다");
  assert.equal(checkSummary({ sent: 3, acked: 2, average: 16 }), "화면 3개 중 2개 응답 · 평균 16 ms");
  assert.equal(checkSummary({ sent: 2, acked: 0, average: null }), "화면 2개 중 0개 응답");
});

test("the open form shows its time left as minutes and seconds", () => {
  assert.equal(formSummary(null), null);
  assert.equal(formSummary({ ttl_s: 287 }), "공인 화면에 작성 창 열림 · 4:47 남음");
  assert.equal(formSummary({ ttl_s: 5 }), "공인 화면에 작성 창 열림 · 0:05 남음");
});

test("a send result reports how many public screens got the command, or why it failed", () => {
  assert.equal(sendSummary({ viewers: 2 }), "공인 화면 2개에 보냈습니다");
  assert.equal(sendSummary({ viewers: 0 }), "보냈지만 지금 열린 공인 화면이 없습니다");
  assert.equal(sendSummary(null, new Error("서버가 응답하지 않습니다")), "보내지 못했습니다: 서버가 응답하지 않습니다");
});

test("command builders produce exactly the remote command contract", () => {
  assert.deepEqual(screenReset(), { kind: "screen.reset", args: {} });
  assert.deepEqual(screenIdle(), { kind: "screen.idle", args: {} });
  assert.deepEqual(energyRooftop("auto"), { kind: "energy.rooftop", args: { building: "BLD_D4", action: "auto" } });
  assert.deepEqual(energyRooftop("show"), { kind: "energy.rooftop", args: { building: "BLD_D4", action: "show" } });
  assert.throws(() => energyRooftop("delete"), /action/);
  assert.deepEqual(panelTab("energy"), { kind: "panel.tab", args: { tab: "energy" } });
  assert.throws(() => panelTab("settings"), /tab/);
  assert.deepEqual(OPERATOR_TABS.map((tab) => tab.value).sort(), ["building", "energy", "simulation", "status"]);
  assert.deepEqual(cameraPreset("d4"), { kind: "camera.preset", args: { preset: "d4" } });
  assert.throws(() => cameraPreset("roof"), /preset/);
  assert.deepEqual(buildingSelect("BLD_D4"), { kind: "building.select", args: { id: "BLD_D4" } });
  assert.throws(() => buildingSelect("RD_1"), /building/);
});

test("the assistant question is trimmed, never empty and capped below the server's argument limit", () => {
  assert.deepEqual(assistantAsk("  지금 캠퍼스 날씨  "), { kind: "assistant.ask", args: { text: "지금 캠퍼스 날씨" } });
  assert.equal(assistantAsk("   "), null);
  assert.equal(assistantAsk("가".repeat(ASSISTANT_TEXT_MAX + 10)).args.text.length, ASSISTANT_TEXT_MAX);
  // The server rejects args over 2000 bytes; a capped Korean question must stay under it.
  assert.ok(new TextEncoder().encode(JSON.stringify(assistantAsk("가".repeat(ASSISTANT_TEXT_MAX)).args)).length < 2000);
});

test("camera and building pickers list every preset and name each landmark building", () => {
  assert.deepEqual(OPERATOR_CAMERA_PRESETS.map((preset) => preset.id), CAMERA_PRESETS.map((preset) => preset.id));
  assert.ok(OPERATOR_BUILDINGS.length >= 4);
  for (const building of OPERATOR_BUILDINGS) {
    assert.match(building.id, /^BLD_/);
    assert.ok(building.name.length > 0, building.id);
  }
  assert.ok(OPERATOR_BUILDINGS.some((building) => building.id === "BLD_D4"));
});
