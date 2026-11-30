import { useSyncExternalStore } from "react";
import { createCampusRouteStore } from "./campusRoute.mjs";

// 패널(출발·도착 고르기)과 3D 장면(경로 요청·그리기)이 함께 쓰는 길찾기 상태 하나.
export const campusRouteStore = createCampusRouteStore();

export function useCampusRoute(selector = (state) => state) {
  const state = useSyncExternalStore(campusRouteStore.subscribe, campusRouteStore.getState, campusRouteStore.getState);
  return selector(state);
}
