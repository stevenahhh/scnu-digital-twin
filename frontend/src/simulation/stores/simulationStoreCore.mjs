const EMPTY_STATS = {
  car_count: 0,
  person_count: 0,
  scooter_count: 0,
  normal_count: 0,
  caution_count: 0,
  warning_count: 0,
  danger_count: 0,
  active_agents: { car: 0, person: 0, scooter: 0 },
  completed_trips: { car: 0, person: 0, scooter: 0 },
  average_travel_time: { car: 0, person: 0, scooter: 0 },
  risk_events: { car_car: 0, car_person: 0, car_scooter: 0, person_scooter: 0 },
  near_miss_count: 0,
  current_risks: 0,
};

const finiteOrNull = (value) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));

// statistics.network_provenance (backend network_provenance.py): every number finite or null, separation optional.
export function normalizeNetworkProvenance(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const key of ["sidewalk_measured_m", "crossing_count", "crossing_connected", "shared_estimated_m", "road_measured_m", "perimeter_osm_m", "person_measured_share", "person_estimated_share"]) out[key] = finiteOrNull(raw[key]);
  const separation = raw.separation && typeof raw.separation === "object" ? raw.separation : null;
  out.separation = separation
    ? { person_on_walkable: finiteOrNull(separation.person_on_walkable), car_on_road: finiteOrNull(separation.car_on_road), seed: finiteOrNull(separation.seed), seconds: finiteOrNull(separation.seconds), generatedAt: typeof separation.generatedAt === "string" ? separation.generatedAt : null }
    : null;
  return out;
}

function validEntity(entity) {
  return Boolean(
    entity &&
      typeof entity.id === "string" &&
      ["car", "person", "scooter"].includes(entity.type) &&
      [entity.x, entity.y ?? 0, entity.z, entity.speed ?? 0, entity.heading ?? 0].every((value) =>
        Number.isFinite(Number(value)),
      ),
  );
}

export function parseSimulationMessage(raw) {
  let payload;
  try {
    payload = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!payload || payload.type !== "simulation_update" || !Array.isArray(payload.entities)) return null;
  const entities = new Map();
  for (const entity of payload.entities) {
    if (validEntity(entity)) entities.set(entity.id, { ...entity });
  }
  return {
    simulationTime: Number.isFinite(Number(payload.simulation_time)) ? Number(payload.simulation_time) : 0,
    scheduledIncident: parseScheduledIncident(payload.scheduled_incident),
    status: ["running", "paused", "stopped"].includes(payload.status) ? payload.status : "stopped",
    scenario: typeof payload.scenario === "string" ? payload.scenario : null,
    configuredCounts: payload.configured_counts ?? null,
    entities,
    riskEvents: Array.isArray(payload.risk_events) ? payload.risk_events.filter((event) => event?.event_id) : [],
    statistics: { ...EMPTY_STATS, ...(payload.statistics || {}), network_provenance: normalizeNetworkProvenance(payload.statistics?.network_provenance) },
    trafficLights: Array.isArray(payload.traffic_lights) ? payload.traffic_lights : [],
    weather: payload.weather || {},
    demandProfile: payload.demand_profile || "daytime",
    timeline: Array.isArray(payload.timeline) ? payload.timeline : [],
  };
}

function parseScheduledIncident(incident) {
  if (!incident || !["approach", "contact", "clearing"].includes(incident.phase)) return null;
  const cars = incident.vehicles;
  if (!Array.isArray(cars) || cars.length !== 2 || cars[0]?.id === cars[1]?.id) return null;
  return cars.every(car => validEntity(car) && car.type === "car") ? incident : null;
}

// 같은 에이전트(아이디와 모든 필드가 같음)면 true. 일시 정지·정지한 서버도 매 틱 같은 스냅숏을 보내므로,
// 이때 이전 Map을 그대로 두어 캔버스가 다시 그리지 않게 한다(TrafficSimulationLayer는 Map이 바뀔 때만 invalidate한다).
export function sameEntities(previous, next) {
  if (previous.size !== next.size) return false;
  for (const [id, entity] of next) {
    const before = previous.get(id);
    if (!before) return false;
    const keys = Object.keys(entity);
    if (keys.length !== Object.keys(before).length) return false;
    for (const key of keys) {
      const a = entity[key];
      const b = before[key];
      if (a !== b && JSON.stringify(a) !== JSON.stringify(b)) return false;
    }
  }
  return true;
}

export function createSimulationStore() {
  let state = {
    connectionStatus: "연결 끊김",
    lastError: null,
    simulationTime: 0,
    status: "stopped",
    entities: new Map(),
    riskEvents: [],
    scheduledIncident: null,
    statistics: { ...EMPTY_STATS },
    trafficLights: [],
    weather: {},
    demandProfile: "daytime",
    timeline: [],
    selectedAgentId: null,
    selectedAgentDetails: null,
    selectionError: null,
    // 교통망 디버그 층이 망·검증 자료를 받지 못했을 때의 한국어 문구(없으면 null).
    networkError: null,
  };
  const listeners = new Set();
  const emit = () => listeners.forEach((listener) => listener());
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setConnectionStatus(connectionStatus, lastError = null) {
      state = { ...state, connectionStatus, lastError };
      emit();
    },
    applyMessage(raw) {
      const parsed = parseSimulationMessage(raw);
      if (!parsed) return false;
      const timelineRestarted =
        parsed.simulationTime < state.simulationTime ||
        (parsed.status === "stopped" && parsed.simulationTime === 0);
      const byId = new Map(
        (timelineRestarted ? [] : state.riskEvents).map((event) => [event.event_id, event]),
      );
      parsed.riskEvents.forEach((event) => byId.set(event.event_id, event));
      if (sameEntities(state.entities, parsed.entities)) parsed.entities = state.entities;
      state = { ...state, ...parsed, riskEvents: Array.from(byId.values()).slice(-100).reverse() };
      emit();
      return true;
    },
    selectAgent(selectedAgentId) {
      state = {
        ...state,
        selectedAgentId: selectedAgentId || null,
        selectedAgentDetails: selectedAgentId === state.selectedAgentId ? state.selectedAgentDetails : null,
        selectionError: null,
      };
      emit();
    },
    setSelectedAgentDetails(selectedAgentDetails, selectionError = null) {
      state = { ...state, selectedAgentDetails, selectionError };
      emit();
    },
    setNetworkError(networkError) {
      if (state.networkError === networkError) return;
      state = { ...state, networkError };
      emit();
    },
    reset() {
      state = { ...state, simulationTime: 0, status: "stopped", entities: new Map(), riskEvents: [], scheduledIncident: null, timeline: [], statistics: { ...EMPTY_STATS }, selectedAgentId: null, selectedAgentDetails: null, selectionError: null };
      emit();
    },
  };
}
