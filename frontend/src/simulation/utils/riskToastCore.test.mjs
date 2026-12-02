import test from "node:test";
import assert from "node:assert/strict";
import { createRiskToastState, expireRiskToasts, formatRiskToast, ingestRiskEvents, isAnnouncedRiskEvent, RISK_TOAST_LIMITS } from "./riskToastCore.mjs";

const event = (id, overrides = {}) => ({
  event_id: id,
  type: "car_pedestrian_conflict",
  risk_level: "danger",
  safety_event: "COLLISION",
  location_id: "CW_012",
  simulation_time: 12.5,
  ...overrides,
});

const primed = () => ingestRiskEvents(createRiskToastState(), [], 0);

test("formatRiskToast names the stage in Korean and labels it as simulation", () => {
  const toast = formatRiskToast(event("risk_1"));
  assert.equal(toast.tone, "danger");
  assert.equal(toast.title, "사고 발생 · 위험 단계: 위험");
  assert.equal(toast.message, "자동차와 보행자 · 충돌 · 위치 CW_012");
  assert.equal(toast.source, "시뮬레이션");
});

test("a warning-stage collision keeps its stage and omits a missing location", () => {
  const toast = formatRiskToast(event("risk_2", { location_id: null, type: "car_scooter_conflict", risk_level: "warning" }));
  assert.equal(toast.tone, "warning");
  assert.equal(toast.title, "사고 발생 · 위험 단계: 경고");
  assert.equal(toast.message, "자동차와 킥보드 · 충돌");
});

test("only actual collisions are announced; danger-stage conflicts stay in the event list", () => {
  assert.equal(isAnnouncedRiskEvent(event("a")), true);
  assert.equal(isAnnouncedRiskEvent(event("b", { risk_level: "warning" })), true);
  assert.equal(isAnnouncedRiskEvent(event("c", { safety_event: "NEAR_MISS" })), false);
  assert.equal(isAnnouncedRiskEvent(event("d", { risk_level: "warning", safety_event: "TRAFFIC_CONFLICT" })), false);
  const state = ingestRiskEvents(primed(), [event("quiet", { safety_event: "NEAR_MISS" })], 1000);
  assert.deepEqual(state.toasts, []);
});

test("the first ingest primes: events already in the store are not announced", () => {
  const state = ingestRiskEvents(createRiskToastState(), [event("old_1"), event("old_2")], 0);
  assert.deepEqual(state.toasts, []);
  const next = ingestRiskEvents(state, [event("new_1", { location_id: "RD_028" }), event("old_1"), event("old_2")], 1000);
  assert.deepEqual(next.toasts.map((toast) => toast.id), ["new_1"]);
});

test("the same event id is announced once however often the store repeats it", () => {
  let state = ingestRiskEvents(primed(), [event("risk_1")], 100);
  state = ingestRiskEvents(state, [event("risk_1")], 200);
  state = ingestRiskEvents(state, [event("risk_1")], 300);
  assert.equal(state.toasts.length, 1);
  assert.equal(state.toasts[0].extra, 0);
});

test("collisions at other places inside the coalesce window fold into the newest toast and keep the worst stage", () => {
  let state = ingestRiskEvents(primed(), [event("risk_1", { risk_level: "warning" })], 1000);
  state = ingestRiskEvents(state, [event("risk_2", { location_id: "RD_028" }), event("risk_1", { risk_level: "warning" })], 1000 + RISK_TOAST_LIMITS.coalesceMs - 1);
  assert.equal(state.toasts.length, 1);
  assert.equal(state.toasts[0].extra, 1);
  assert.equal(state.toasts[0].tone, "danger");
  assert.equal(state.toasts[0].message, "자동차와 보행자 · 충돌 · 위치 RD_028");
});

test("a repeat at the same place stays quiet for the place cooldown, then announces again", () => {
  let state = ingestRiskEvents(primed(), [event("first")], 1000);
  state = expireRiskToasts(state, 1e6);
  state = ingestRiskEvents(state, [event("repeat", { simulation_time: 60 })], 1000 + RISK_TOAST_LIMITS.placeCooldownMs - 1);
  assert.deepEqual(state.toasts, []);
  state = ingestRiskEvents(state, [event("elsewhere", { location_id: "RD_028", simulation_time: 61 })], 1000 + RISK_TOAST_LIMITS.placeCooldownMs - 1);
  assert.deepEqual(state.toasts.map((toast) => toast.id), ["elsewhere"]);
  state = expireRiskToasts(state, 1e7);
  state = ingestRiskEvents(state, [event("later", { simulation_time: 400 })], 1000 + RISK_TOAST_LIMITS.placeCooldownMs);
  assert.deepEqual(state.toasts.map((toast) => toast.id), ["later"]);
});

test("new toasts after the coalesce window are capped at the visible limit", () => {
  let state = primed();
  for (let index = 0; index < RISK_TOAST_LIMITS.maxVisible + 2; index += 1) {
    state = ingestRiskEvents(state, [event(`risk_${index}`, { location_id: `CW_${index}` })], (index + 1) * (RISK_TOAST_LIMITS.coalesceMs + 1));
  }
  assert.equal(state.toasts.length, RISK_TOAST_LIMITS.maxVisible);
  assert.equal(state.toasts[0].id, `risk_${RISK_TOAST_LIMITS.maxVisible + 1}`);
});

test("toasts expire after their stage's display time", () => {
  let state = ingestRiskEvents(primed(), [event("warn", { risk_level: "warning" })], 1000);
  state = ingestRiskEvents(state, [event("bad", { location_id: "RD_028" })], 1000 + RISK_TOAST_LIMITS.coalesceMs + 1);
  const later = expireRiskToasts(state, 1000 + RISK_TOAST_LIMITS.durationMs.warning);
  assert.deepEqual(later.toasts.map((toast) => toast.id), ["bad"]);
  assert.deepEqual(expireRiskToasts(later, 1e9).toasts, []);
});

test("after a reset the server reuses event ids; the simulation time keeps a new event apart", () => {
  let state = ingestRiskEvents(primed(), [event("risk_1")], 1000);
  state = ingestRiskEvents(state, [], 2000);
  state = ingestRiskEvents(state, [event("risk_1")], 3000);
  assert.equal(state.toasts.length, 1);
  state = ingestRiskEvents(state, [event("risk_1", { simulation_time: 3.2, location_id: "RD_028" })], 3000 + RISK_TOAST_LIMITS.coalesceMs + 1);
  assert.equal(state.toasts.length, 2);
});
