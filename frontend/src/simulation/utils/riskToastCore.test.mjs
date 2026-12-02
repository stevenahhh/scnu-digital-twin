import test from "node:test";
import assert from "node:assert/strict";
import { createRiskToastState, expireRiskToasts, formatRiskToast, ingestRiskEvents, isAnnouncedRiskEvent, RISK_TOAST_LIMITS } from "./riskToastCore.mjs";

const event = (id, overrides = {}) => ({
  event_id: id,
  type: "car_pedestrian_conflict",
  risk_level: "danger",
  safety_event: "NEAR_MISS",
  location_id: "CW_012",
  simulation_time: 12.5,
  ...overrides,
});

test("formatRiskToast names the stage in Korean and labels it as simulation", () => {
  const toast = formatRiskToast(event("risk_1", { risk_level: "danger", safety_event: "COLLISION" }));
  assert.equal(toast.tone, "danger");
  assert.equal(toast.title, "사고 발생 · 위험 단계: 위험");
  assert.equal(toast.message, "자동차와 보행자 · 충돌 · 위치 CW_012");
  assert.equal(toast.source, "시뮬레이션");
});

test("formatRiskToast without a collision says 위험 감지 and omits a missing location", () => {
  const toast = formatRiskToast(event("risk_2", { location_id: null, type: "car_scooter_conflict", risk_level: "warning" }));
  assert.equal(toast.tone, "warning");
  assert.equal(toast.title, "위험 감지 · 위험 단계: 경고");
  assert.equal(toast.message, "자동차와 킥보드 · 아차사고");
});

test("the first ingest primes: events already in the store are not announced", () => {
  const primed = ingestRiskEvents(createRiskToastState(), [event("old_1"), event("old_2")], 0);
  assert.deepEqual(primed.toasts, []);
  const next = ingestRiskEvents(primed, [event("new_1"), event("old_1"), event("old_2")], 1000);
  assert.deepEqual(next.toasts.map((toast) => toast.id), ["new_1"]);
});

test("the same event id is announced once however often the store repeats it", () => {
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  state = ingestRiskEvents(state, [event("risk_1")], 100);
  state = ingestRiskEvents(state, [event("risk_1")], 200);
  state = ingestRiskEvents(state, [event("risk_1")], 300);
  assert.equal(state.toasts.length, 1);
  assert.equal(state.toasts[0].extra, 0);
});

test("only accidents and danger-stage events are announced; plain warnings stay in the event list", () => {
  assert.equal(isAnnouncedRiskEvent(event("a", { risk_level: "warning", safety_event: "TRAFFIC_CONFLICT" })), false);
  assert.equal(isAnnouncedRiskEvent(event("b", { risk_level: "warning", safety_event: "COLLISION" })), true);
  assert.equal(isAnnouncedRiskEvent(event("c", { risk_level: "danger", safety_event: "TRAFFIC_CONFLICT" })), true);
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  state = ingestRiskEvents(state, [event("quiet", { risk_level: "warning", safety_event: "TRAFFIC_CONFLICT" })], 1000);
  assert.deepEqual(state.toasts, []);
});

test("events inside the coalesce window fold into the newest toast and keep the worst stage", () => {
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  state = ingestRiskEvents(state, [event("risk_1", { risk_level: "warning", safety_event: "COLLISION" })], 1000);
  state = ingestRiskEvents(state, [event("risk_2"), event("risk_1", { risk_level: "warning", safety_event: "COLLISION" })], 1000 + RISK_TOAST_LIMITS.coalesceMs - 1);
  assert.equal(state.toasts.length, 1);
  assert.equal(state.toasts[0].extra, 1);
  assert.equal(state.toasts[0].tone, "danger");
  assert.equal(state.toasts[0].title, "위험 감지 · 위험 단계: 위험");
});

test("events after the coalesce window open a new toast, capped at the visible limit", () => {
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  for (let index = 0; index < RISK_TOAST_LIMITS.maxVisible + 2; index += 1) {
    state = ingestRiskEvents(state, [event(`risk_${index}`)], (index + 1) * (RISK_TOAST_LIMITS.coalesceMs + 1));
  }
  assert.equal(state.toasts.length, RISK_TOAST_LIMITS.maxVisible);
  assert.equal(state.toasts[0].id, `risk_${RISK_TOAST_LIMITS.maxVisible + 1}`);
});

test("toasts expire after their stage's display time", () => {
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  state = ingestRiskEvents(state, [event("warn", { risk_level: "warning", safety_event: "COLLISION" })], 1000);
  state = ingestRiskEvents(state, [event("bad")], 1000 + RISK_TOAST_LIMITS.coalesceMs + 1);
  const later = expireRiskToasts(state, 1000 + RISK_TOAST_LIMITS.durationMs.warning);
  assert.deepEqual(later.toasts.map((toast) => toast.id), ["bad"]);
  assert.deepEqual(expireRiskToasts(later, 1e9).toasts, []);
});

test("after a reset the server reuses event ids; the simulation time keeps a new event apart", () => {
  let state = ingestRiskEvents(createRiskToastState(), [], 0);
  state = ingestRiskEvents(state, [event("risk_1")], 1000);
  state = ingestRiskEvents(state, [], 2000);
  state = ingestRiskEvents(state, [event("risk_1")], 3000);
  assert.equal(state.toasts.length, 1);
  state = ingestRiskEvents(state, [event("risk_1", { simulation_time: 3.2 })], 3000 + RISK_TOAST_LIMITS.coalesceMs + 1);
  assert.equal(state.toasts.length, 2);
});
