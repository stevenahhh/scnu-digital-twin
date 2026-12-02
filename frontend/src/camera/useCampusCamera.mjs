import { useCallback, useEffect, useRef, useState } from "react";
import { CAMERA_PRESETS, CLUSTER_OFFSET, D4_CAMERA_OFFSET, OVERVIEW_PRESET_ID } from "./cameraPresets.mjs";

const OVERVIEW_PRESET = CAMERA_PRESETS.find((preset) => preset.id === OVERVIEW_PRESET_ID);
import { isFlyToEvent, useFlyTo } from "./useFlyTo.mjs";
import { isCameraStepEvent } from "./cameraCommands.mjs";
import { useCameraTour } from "./useCameraTour.mjs";

// Main 3D 캠퍼스의 시점 버튼·투어·궤도 조작. 눌린 시점(activePresetId)은 사용자가 직접 궤도 조작을 시작하면 지운다.
// activePresetRef는 "카메라가 시점 버튼으로 간 자리에 있는가"를 렌더 없이 읽어야 하는 근접 판정용이다.
export function useCampusCamera({ controlsRef, getScene, onOrbitStart, onOrbitEnd }) {
  const [activePresetId, setActivePresetId] = useState(OVERVIEW_PRESET_ID);
  const activePresetRef = useRef(activePresetId);
  const [catGroup, setCatGroup] = useState(null);
  const nextCat = useRef(0);
  const { flyTo } = useFlyTo({ controlsRef, getScene });

  useEffect(() => {
    activePresetRef.current = activePresetId;
  }, [activePresetId]);

  const goToPreset = useCallback((preset) => {
    if (!flyTo(preset)) return;
    setActivePresetId(preset.id);
  }, [flyTo]);
  const { touring, toggleTour, stopTour } = useCameraTour({ presets: CAMERA_PRESETS, activeId: activePresetId, goToPreset });

  const selectPreset = useCallback((preset) => {
    stopTour();
    goToPreset(preset);
  }, [goToPreset, stopTour]);

  const visitNextCat = useCallback(() => {
    if (!catGroup?.children.length) return;
    const index = nextCat.current % catGroup.children.length;
    const cat = catGroup.children[index];
    const target = cat.getWorldPosition(cat.position.clone());
    target.y += .23;
    const yaw = cat.userData.catViewYaw;
    const position = [target.x + 2.9*Math.sin(yaw), target.y + 1.15, target.z + 2.9*Math.cos(yaw)];
    const id = `cat:${cat.name}`;
    stopTour();
    if (flyTo({ id, target: target.toArray(), position })) {
      nextCat.current = index + 1;
      activePresetRef.current = id;
      setActivePresetId(id);
    }
  }, [catGroup, flyTo, stopTour]);

  // 건물(들)의 경계 상자 가운데로 날아간다. 장면에서 그 노드를 못 찾으면 전체 시점 좌표를 쓴다.
  const flyToFocus = useCallback((id, focus, offset) => {
    stopTour();
    const preset = { id, focus, offset, position: OVERVIEW_PRESET.position, target: OVERVIEW_PRESET.target };
    if (flyTo(preset)) setActivePresetId(null);
  }, [flyTo, stopTour]);
  // 검색으로 고른 건물 하나(D4 시점과 같은 거리).
  const flyToBuilding = useCallback((elementId) => flyToFocus(`building:${elementId}`, [elementId], D4_CAMERA_OFFSET), [flyToFocus]);
  // 길찾기의 출발·도착 건물을 함께(건물 묶음 시점과 같은 거리).
  const flyToBuildings = useCallback((elementIds) => flyToFocus(`buildings:${elementIds.join("+")}`, elementIds, CLUSTER_OFFSET), [flyToFocus]);

  // 정해진 자리({ position, target }, 장면 좌표)로 날아간다. 도로 통제 모드의 수직 시점이 쓴다. 비행을 시작하지 못하면 false.
  const flyToView = useCallback((view, callbacks) => {
    stopTour();
    const flying = flyTo({ id: "view", position: view.position, target: view.target }, callbacks);
    if (flying) setActivePresetId(null);
    return flying;
  }, [flyTo, stopTour]);

  // 처음 시점(카메라 단추·H 키): 전체 시점으로 돌아간다.
  const goHome = useCallback(() => selectPreset(OVERVIEW_PRESET), [selectPreset]);

  // 시점 비행이 보낸 start는 사용자 조작이 아니므로 투어와 눌린 표시를 그대로 둔다. 단추·키 한 단계 이동은 해상도를 낮추지 않는다
  // (연속 제스처와 비행만 낮춘다). 카메라가 시점에서 벗어나므로 눌린 표시와 투어는 풀린다.
  const handleOrbitStart = useCallback((event) => {
    if (!isCameraStepEvent(event)) onOrbitStart(event);
    if (isFlyToEvent(event)) {
      setActivePresetId(id => event.drone || id?.startsWith("cat:") ? null : id);
      return;
    }
    stopTour();
    setActivePresetId(null);
  }, [onOrbitStart, stopTour]);
  const handleOrbitEnd = useCallback((event) => {
    if (!isCameraStepEvent(event)) onOrbitEnd();
  }, [onOrbitEnd]);

  return {
    setCatGroup, visitNextCat: catGroup ? visitNextCat : null,
    controlsRef, activePresetId, activePresetRef, selectPreset, goHome, flyToBuilding, flyToBuildings, flyToView, touring, toggleTour, stopTour,
    handleOrbitStart, handleOrbitEnd,
  };
}
