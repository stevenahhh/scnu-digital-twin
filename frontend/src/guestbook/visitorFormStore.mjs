import { useSyncExternalStore } from "react";

// 공인 화면에 떠 있어야 할 방명록 작성 창. 조작 대시보드가 열면(guestbook.form.open) 생기고, 서버가 닫거나
// (제출·취소·새 창으로 교체) 남은 시간이 다 되거나 이 화면에서 닫으면(dismiss) 사라진다.
export function createVisitorFormStore(now = () => Date.now()) {
  let form = null;
  const listeners = new Set();
  const set = (next) => {
    form = next;
    listeners.forEach((listener) => listener());
  };
  return {
    apply(event) {
      if (event.type === "open") set(event.ttl_s > 0 ? { request_id: event.request_id, deadline: now() + event.ttl_s * 1000 } : null);
      else if (event.type === "close" && form?.request_id === event.request_id) set(null);
    },
    dismiss(requestId) {
      if (form?.request_id === requestId) set(null);
    },
    current: () => (form && now() < form.deadline ? form : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const visitorFormStore = createVisitorFormStore();

export const useVisitorForm = () => useSyncExternalStore(visitorFormStore.subscribe, visitorFormStore.current, () => null);
