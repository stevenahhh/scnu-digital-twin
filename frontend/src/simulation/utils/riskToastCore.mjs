import { safetyEventLabel } from "./simulationLabels.mjs";

// 시뮬레이션 위험 이벤트(backend/simulation/risk_engine.py evaluate)를 토스트로 바꾸는 순수 계산.
// 서버는 같은 짝을 8초 안에 다시 보내지 않지만, 여러 짝이 한꺼번에 올 수 있어 짧은 창 안의 이벤트는 토스트 하나로 합친다.
// 같은 장소의 사고는 placeCooldownMs 동안 다시 알리지 않는다. exhibition_calm에서 시간당 4~12건이다(backend/simulation/README.md).
export const RISK_TOAST_LIMITS = Object.freeze({
  coalesceMs: 4000,
  placeCooldownMs: 300000,
  maxVisible: 3,
  durationMs: Object.freeze({ warning: 6000, danger: 9000 }),
  seenLimit: 500,
});

const STAGE_LABEL = Object.freeze({ caution: "주의", warning: "경고", danger: "위험" });
const SEVERITY = Object.freeze({ caution: 1, warning: 2, danger: 3 });
const PAIR_LABEL = Object.freeze({
  car_pedestrian_conflict: "자동차와 보행자",
  car_scooter_conflict: "자동차와 킥보드",
  scooter_pedestrian_conflict: "킥보드와 보행자",
  car_car_conflict: "자동차 간",
  scooter_scooter_conflict: "킥보드 간",
});

const toneOf = (level) => (level === "danger" ? "danger" : "warning");
const severityOf = (level) => SEVERITY[level] ?? SEVERITY.warning;
// 서버는 재시작·초기화 뒤 event_id 번호를 1부터 다시 매긴다. 시뮬레이션 시각을 더해 새 이벤트를 구분한다.
const eventKey = (event) => `${event.event_id}@${event.simulation_time ?? ""}`;
const placeKey = (event) => event.location_id || `type:${event.type}`;

// 실제 사고(모양 겹침, COLLISION)만 알린다. 아차사고·상충은 위험 단계라도 관리자 패널의 이벤트 목록에만 남긴다.
export function isAnnouncedRiskEvent(event) {
  return event.safety_event === "COLLISION";
}

export function formatRiskToast(event) {
  const level = STAGE_LABEL[event.risk_level] ? event.risk_level : "warning";
  const parts = [PAIR_LABEL[event.type] ?? "교통 객체", safetyEventLabel(event.safety_event)];
  if (event.location_id) parts.push(`위치 ${event.location_id}`);
  return {
    id: event.event_id,
    key: eventKey(event),
    level,
    tone: toneOf(level),
    title: `사고 발생 · 위험 단계: ${STAGE_LABEL[level]}`,
    message: parts.join(" · "),
    source: "시뮬레이션",
  };
}

export function createRiskToastState() {
  return { primed: false, seen: [], toasts: [], places: {} };
}

// events: 스토어의 riskEvents(최신이 앞). 처음 한 번은 이미 쌓인 이벤트를 본 것으로만 기록하고 알리지 않는다.
export function ingestRiskEvents(state, events, now) {
  const seen = new Set(state.seen);
  const fresh = [];
  for (const event of events) {
    if (!event?.event_id) continue;
    const key = eventKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(event);
  }
  const seenList = [...state.seen, ...fresh.map(eventKey)].slice(-RISK_TOAST_LIMITS.seenLimit);
  if (!state.primed) return { ...state, primed: true, seen: seenList };
  if (!fresh.length) return state.seen.length === seenList.length ? state : { ...state, seen: seenList };

  let toasts = state.toasts;
  const places = { ...state.places };
  // fresh는 최신이 앞이다. 오래된 것부터 넣어야 가장 최신 이벤트가 토스트 제목이 된다.
  for (const event of fresh.filter(isAnnouncedRiskEvent).reverse()) {
    const place = places[placeKey(event)];
    if (place !== undefined && now - place < RISK_TOAST_LIMITS.placeCooldownMs) continue;
    places[placeKey(event)] = now;
    const [latest, ...rest] = toasts;
    if (latest && now - latest.updatedAt < RISK_TOAST_LIMITS.coalesceMs) {
      const worst = severityOf(event.risk_level) >= severityOf(latest.level) ? event : { ...event, risk_level: latest.level };
      toasts = [{ ...formatRiskToast(worst), key: latest.key, createdAt: latest.createdAt, updatedAt: now, extra: latest.extra + 1 }, ...rest];
    } else {
      toasts = [{ ...formatRiskToast(event), createdAt: now, updatedAt: now, extra: 0 }, ...toasts].slice(0, RISK_TOAST_LIMITS.maxVisible);
    }
  }
  return { primed: true, seen: seenList, toasts, places };
}

export function expireRiskToasts(state, now) {
  const toasts = state.toasts.filter((toast) => now - toast.updatedAt < RISK_TOAST_LIMITS.durationMs[toast.tone]);
  return toasts.length === state.toasts.length ? state : { ...state, toasts };
}

export function dismissRiskToast(state, key) {
  return { ...state, toasts: state.toasts.filter((toast) => toast.key !== key) };
}
