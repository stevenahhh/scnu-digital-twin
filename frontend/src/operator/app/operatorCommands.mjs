// 조작 대시보드가 공인 화면에 보내는 원격 명령({ kind, args }). 종류는 weather/api/guestbook.py의 REMOTE_COMMANDS이고
// 화면 쪽 처리기는 frontend/src/live/remoteCommands.mjs에 등록된다. 3D 코드를 불러오지 않는 모듈만 가져온다.
import { CAMERA_PRESETS } from "../../camera/cameraPresets.mjs";
import { LANDMARK_IDS } from "../../labels/labelRegistry.mjs";
import { CAMPUS_BUILDING_MAP } from "../../utils/buildingLabels.mjs";

// 서버는 args를 2000바이트까지 받는다. 한글 500자는 JSON으로 약 1500바이트다.
export const ASSISTANT_TEXT_MAX = 500;
export const ROOFTOP_BUILDING = "BLD_D4";
export const ROOFTOP_ACTIONS = Object.freeze(["show", "auto"]);

// 대시보드 패널 탭(panel/DashboardPanel.jsx의 DASHBOARD_TABS와 같은 값·이름). 패널 모듈은 장면 코드를 함께 불러오므로 가져오지 않는다.
export const OPERATOR_TABS = Object.freeze([
  { value: "status", label: "현황" },
  { value: "building", label: "건물" },
  { value: "energy", label: "에너지" },
  { value: "simulation", label: "시뮬레이션" },
]);

export const OPERATOR_CAMERA_PRESETS = Object.freeze(
  CAMERA_PRESETS.map(({ id, title, description }) => ({ id, title, description })),
);

const NAME_BY_ID = Object.fromEntries(Object.entries(CAMPUS_BUILDING_MAP).map(([name, id]) => [id, name]));
// 라벨 층의 주요 건물(LANDMARK_IDS) 중 이름이 있는 것.
export const OPERATOR_BUILDINGS = Object.freeze(
  LANDMARK_IDS.filter((id) => NAME_BY_ID[id]).map((id) => ({ id, name: NAME_BY_ID[id] })),
);

export const QUICK_PROMPTS = Object.freeze(["지금 캠퍼스 날씨", "지금 시원한 곳"]);

const command = (kind, args = {}) => ({ kind, args });

export const assistantOpen = () => command("assistant.open");
export const assistantClose = () => command("assistant.close");
export const screenReset = () => command("screen.reset");
// 대기 화면(드론 에어샷)으로 바로 들어간다. 화면 쪽 처리기는 idle/useIdleAirshot.mjs다.
export const screenIdle = () => command("screen.idle");

// 빈 질문은 보내지 않는다(null).
export function assistantAsk(text) {
  const trimmed = String(text ?? "").trim().slice(0, ASSISTANT_TEXT_MAX);
  return trimmed ? command("assistant.ask", { text: trimmed }) : null;
}

export function cameraPreset(preset) {
  if (!CAMERA_PRESETS.some((item) => item.id === preset)) throw new RangeError(`unknown camera preset: ${preset}`);
  return command("camera.preset", { preset });
}

export function panelTab(tab) {
  if (!OPERATOR_TABS.some((item) => item.value === tab)) throw new RangeError(`unknown panel tab: ${tab}`);
  return command("panel.tab", { tab });
}

export function buildingSelect(id) {
  if (!/^BLD_/.test(id)) throw new RangeError(`not a building id: ${id}`);
  return command("building.select", { id });
}

export function energyRooftop(action) {
  if (!ROOFTOP_ACTIONS.includes(action)) throw new RangeError(`unknown rooftop action: ${action}`);
  return command("energy.rooftop", { building: ROOFTOP_BUILDING, action });
}
