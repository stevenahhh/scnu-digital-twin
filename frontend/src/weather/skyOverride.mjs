import { useSyncExternalStore } from "react";

// 관리자가 시뮬레이션 탭에서 고른 하늘 연출(weatherEffects.SKY_OVERRIDES의 키). null이면 실제 날씨를 따른다.
// 이 브라우저의 화면 연출에만 쓰고 서버나 다른 사람 화면에는 보내지 않는다.
let override = null;
const listeners = new Set();

export const skyOverrideStore = {
  get: () => override,
  set(next) {
    if (next === override) return;
    override = next;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useSkyOverride() {
  return useSyncExternalStore(skyOverrideStore.subscribe, skyOverrideStore.get, skyOverrideStore.get);
}
