import { useSyncExternalStore } from "react";
import { createTopDownModeStore } from "./topDownMode.mjs";

// 관리자 화면의 도로 통제 모드 하나. 통제 패널 토글과 챗봇 통제 확인이 켜고, CampusScene이 카메라 기울기를 이 상태로 묶는다.
export const topDownModeStore = createTopDownModeStore();

export function useTopDownMode() {
  return useSyncExternalStore(topDownModeStore.subscribe, topDownModeStore.getState, topDownModeStore.getState);
}
