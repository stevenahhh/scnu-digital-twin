// 폭파 시뮬레이션 모드를 켜고 끄는 전역 상태. 켜져 있는 동안 App은 역할 화면 대신 폭파 모드를 띄운다.
let open = false;
const listeners = new Set();

const set = (value) => {
  if (open === value) return;
  open = value;
  listeners.forEach((listener) => listener());
};

export const blastMode = Object.freeze({
  isOpen: () => open,
  open: () => set(true),
  close: () => set(false),
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
});
