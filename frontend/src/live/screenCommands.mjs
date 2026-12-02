import { useEffect, useRef } from "react";
import { findCameraPreset } from "../camera/cameraPresets.mjs";
import { remoteCommands } from "./remoteCommands.mjs";

// 조작 대시보드의 원격 명령 중 화면(카메라, 패널, 건물 선택, 에너지 옥상, 초기화)을 움직이는 것들.
// 도우미 명령(assistant.open/close/ask)은 AssistantDock이 직접 처리한다. 대화창의 펼침과 입력은 그 컴포넌트 안에 있다.
// 대기 화면 명령(screen.idle)은 idle/useIdleAirshot.mjs가 처리한다.
// 잘못된 인자는 예외로 거절한다. 레지스트리(remoteCommands.run)가 그 명령만 실패로 돌려주고 연결은 그대로 둔다.
export const SCREEN_COMMAND_KINDS = Object.freeze(["camera.preset", "panel.tab", "building.select", "energy.rooftop", "screen.reset"]);
// 에너지 탭의 D4 옥상 편집기가 여는 기본 시나리오(RoofEditor와 서버 시드의 D4-scenario-south-2x8).
export const ROOF_SCENARIO_ID = "D4-scenario-south-2x8";
const BUILDING_ID = /^BLD_[A-Za-z0-9_]+$/;
const ROOF_ACTIONS = new Set(["show", "auto"]);

// dashboard: { tabs, isCampus, camera, flow, panelState, setActiveTab, pickBuilding, openRoofEditor?, closeOverlays, runCommand }
// runCommand는 다른 명령을 같은 레지스트리로 실행한다(초기화가 도우미 대화창을 접을 때 쓴다).
// pickBuilding은 검색 결과를 고른 것과 같은 길(선택 + 카메라 이동)이다. openRoofEditor가 없는 화면(학생)은 에너지 명령을 무시한다.
export function createScreenCommands(dashboard) {
  const { tabs, isCampus, camera, flow, panelState, setActiveTab } = dashboard;
  const showTab = (tab) => {
    setActiveTab(tab);
    panelState.reveal();
  };
  return {
    "camera.preset": ({ preset }) => {
      const found = findCameraPreset(preset);
      if (!found) throw new Error(`unknown camera preset: ${preset}`);
      camera.selectPreset(found);
    },
    "panel.tab": ({ tab }) => {
      if (!tabs.includes(tab)) throw new Error(`tab not on this screen: ${tab}`);
      if (!isCampus) flow.exitD4Section();
      showTab(tab);
    },
    "building.select": ({ id }) => {
      if (typeof id !== "string" || !BUILDING_ID.test(id)) throw new Error(`building id must be BLD_*: ${id}`);
      const entry = flow.labelRegistry?.get(id);
      if (entry) {
        dashboard.pickBuilding(entry);
        return;
      }
      flow.selectFromUrl(id);
      camera.flyToBuilding(id);
    },
    "energy.rooftop": ({ building, action }, command = {}) => {
      if (!dashboard.openRoofEditor) return;
      if (building !== "BLD_D4") throw new Error(`rooftop editor exists for BLD_D4 only: ${building}`);
      if (!ROOF_ACTIONS.has(action)) throw new Error(`unknown rooftop action: ${action}`);
      const requestKey = command.command_id ?? `${Date.now()}`;
      showTab("energy");
      dashboard.openRoofEditor({
        buildingId: "D4", scenarioId: ROOF_SCENARIO_ID, requestKey, autoPlaceKey: action === "auto" ? requestKey : null,
      });
    },
    "screen.reset": () => {
      dashboard.runCommand({ kind: "assistant.close", args: {} });
      dashboard.closeOverlays();
      if (!isCampus) flow.exitD4Section();
      flow.closeMicroclimate();
      camera.goHome();
      showTab("status");
    },
  };
}

// 화면이 붙어 있는 동안 화면 명령을 등록한다. 명령이 오면 그 순간의 대시보드 상태로 처리기를 만든다.
export function useScreenCommands(dashboard) {
  const latest = useRef(dashboard);
  latest.current = dashboard;
  useEffect(() => {
    const unregister = SCREEN_COMMAND_KINDS.map((kind) => remoteCommands.register(kind, (args, command) => createScreenCommands({ runCommand: (next) => remoteCommands.run(next), ...latest.current })[kind](args, command)));
    return () => unregister.forEach((dispose) => dispose());
  }, []);
}

// 원격 질문을 입력창에 보이게 채우는 단계: 길어져 가는 접두부 목록이고 마지막은 전체 문장이다. 단계 수는 maxFrames를 넘지 않는다.
export function typingFrames(text, maxFrames = 24) {
  const characters = Array.from(text);
  const count = Math.min(characters.length, maxFrames);
  return Array.from({ length: count }, (_, index) => characters.slice(0, Math.ceil((characters.length * (index + 1)) / count)).join(""));
}
