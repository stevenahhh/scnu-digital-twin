import { useSyncExternalStore } from "react";

// 재생을 기다리는 방명록 입장. 실시간 연결(CampusScene, 의대 장면에서도 유지)이 채우고 캠퍼스 장면의 입장 층이 비운다.
// 숨겨진 탭은 입장을 쌓지 않는다. 다시 보일 때 밀린 장면이 연달아 재생되지 않게 한다.
let queue = [];
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());

export const entranceQueue = {
  push(visit, visible = globalThis.document?.visibilityState !== "hidden") {
    if (!visible) return false;
    queue = [...queue, visit];
    emit();
    return true;
  },
  // 같은 입장을 두 번 끝내도 다음 방문자를 건너뛰지 않도록 맨 앞이 그 입장일 때만 뺀다.
  finish(eventId) {
    if (queue[0]?.event_id !== eventId) return;
    queue = queue.slice(1);
    emit();
  },
  current: () => queue[0] ?? null,
  reset() {
    queue = [];
    emit();
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useCurrentEntrance = () => useSyncExternalStore(entranceQueue.subscribe, entranceQueue.current, () => null);
