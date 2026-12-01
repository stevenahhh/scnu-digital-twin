// 도로 통제 모드: 카메라를 학교 위에서 수직으로 내려다보게 묶는다. 켜는 이유(통제 패널 토글, 챗봇 통제 확인 대기)가
// 하나라도 남아 있으면 켜져 있고, 자유 카메라 키(Mac은 Command, 그 밖은 Alt)를 누르는 동안만 free로 풀린다.
// settled는 수직 시점까지의 비행이 끝났는지다. 그 전에 극각을 묶으면 OrbitControls가 카메라를 한번에 세워 튀다.

// OrbitControls 극각 상한. 0이면 방위가 정해지지 않아 회전이 튀므로 아주 작은 값을 둔다.
export const TOP_DOWN_POLAR = 1e-4;
// 모드에 들어갈 때 캠퍼스 전체를 위에서 담는 시점(장면 좌표, 전체 시점과 같은 목표점).
export const CAMPUS_TOP_DOWN = Object.freeze({ target: Object.freeze([0, 0, 0]), height: 380 });

export function createTopDownModeStore() {
  let state = { active: false, free: false, settled: true, reasons: [] };
  const listeners = new Set();
  const set = (next) => {
    if (next.active === state.active && next.free === state.free && next.settled === state.settled
      && next.reasons.join() === state.reasons.join()) return;
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    enter(reason) {
      if (state.reasons.includes(reason)) return;
      set({ active: true, free: state.free, settled: state.active ? state.settled : false, reasons: [...state.reasons, reason] });
    },
    exit(reason) {
      if (!state.reasons.includes(reason)) return;
      const reasons = state.reasons.filter((item) => item !== reason);
      set({ active: reasons.length > 0, free: reasons.length > 0 && state.free, settled: reasons.length > 0 ? state.settled : true, reasons });
    },
    setFree(free) {
      const next = state.active && Boolean(free);
      // 키를 떼면 다시 수직 시점으로 날아간 뒤에 묶는다
      set({ ...state, free: next, settled: state.free && !next ? false : state.settled });
    },
    settle() {
      set({ ...state, settled: true });
    },
    // 수직 시점을 다시 날아야 할 때(챗봇이 다른 도로를 제안했을 때) 잠금을 잠시 푼다
    unsettle() {
      if (state.active) set({ ...state, settled: false });
    },
  };
}

// 꺼져 있으면 평소 범위, 잠기면 수직, 그 사이(수직 시점으로 날아가는 중이거나 자유 카메라)는 바로 위부터 평소 최대 기울기까지 연다.
export function polarLimits(state, defaults) {
  if (!state.active) return defaults;
  if (!state.free && state.settled !== false) return { minPolarAngle: 0, maxPolarAngle: TOP_DOWN_POLAR };
  return { minPolarAngle: 0, maxPolarAngle: defaults.maxPolarAngle };
}

// 기울기 범위를 한 번에 바꾸면 OrbitControls가 카메라를 한 프레임에 세우거나 눕힌다. 카메라(polar)가 범위 밖이면
// 그 쪽 경계를 카메라 자리에서 출발해 프레임마다 k만큼만 목표로 옮겨 천천히 끌어들이고, 범위 안이면 목표 범위를 그대로 준다.
export function springPolarLimits(target, polar, k) {
  const SNAP = 1e-3;
  const min = target.minPolarAngle > polar + SNAP ? polar + (target.minPolarAngle - polar) * k : target.minPolarAngle;
  const max = target.maxPolarAngle < polar - SNAP ? polar - (polar - target.maxPolarAngle) * k : target.maxPolarAngle;
  return { minPolarAngle: min, maxPolarAngle: max, settled: min === target.minPolarAngle && max === target.maxPolarAngle };
}

// 목표점 바로 위 height만큼 높은 카메라. z를 아주 조금 밀어 OrbitControls의 위 방향 계산이 성립하게 한다.
export function topDownView(target, height) {
  const [x, y, z] = target;
  return { position: [x, y + height, z + height * 1e-4], target: [x, y, z] };
}

// 통제할 도로 묶음을 내려다볼 높이: 캠퍼스 전체(380)에서 아주 살짝만 다가간다. 주변 도로가 함께 보여야 위치를 알 수 있다.
export const topDownHeight = (extent) => Math.min(360, Math.max(220, extent * 2.5));

// Mac은 Command와 Alt(Option) 둘 다, 그 밖은 Alt만(Windows 키는 운영체제가 가로챈다)
export const isFreeCameraKey = (event, mac) => event.key === "Alt" || (mac && event.key === "Meta");
export const freeCameraKeyLabel = (mac) => (mac ? "⌘ Command" : "Alt");
export function isMacPlatform(navigatorLike = globalThis.navigator) {
  // userAgentData.platform은 빈 문자열일 수 있어 ??가 아니라 ||로 넘긴다
  return /mac|iphone|ipad/i.test(navigatorLike?.userAgentData?.platform || navigatorLike?.platform || "");
}
