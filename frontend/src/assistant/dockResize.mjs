// 도우미 창 높이 조절. 창은 아래 모서리가 고정되어 위쪽 가장자리를 끌면 위로 자라고 줄어든다.
export const DOCK_MIN_HEIGHT_PX = 240;
// 위쪽 HUD 막대(검색·시점 메뉴)와 겹치지 않게 남기는 높이.
const HUD_BAR_CLEARANCE_PX = 72;
export const DOCK_KEY_STEP_PX = 40;

export function dockHeightBounds({ viewportHeight, bottomPx }) {
  return { min: DOCK_MIN_HEIGHT_PX, max: Math.max(DOCK_MIN_HEIGHT_PX, viewportHeight - bottomPx - HUD_BAR_CLEARANCE_PX) };
}

// startHeight에서 startY로 누른 포인터가 y로 왔을 때의 높이. 위로 끌면(y가 작아지면) 커진다.
export function resizeDockHeight(startHeight, startY, y, { min, max }) {
  return Math.round(Math.min(max, Math.max(min, startHeight + (startY - y))));
}
