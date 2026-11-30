import { useEffect, useRef } from "react";
import { simulationToThree } from "../simulation/utils/coordinateTransform";
import { CAMPUS_TRAFFIC_COORDINATE_CONFIG } from "../simulation/utils/campusTrafficCoordinates.mjs";
import { segmentsBounds } from "../restrictions/restrictionPreview.mjs";
import { useRestrictionPreview } from "../restrictions/useRestrictionPreview.mjs";
import { CAMPUS_TOP_DOWN, isFreeCameraKey, isMacPlatform, topDownHeight, topDownView } from "./topDownMode.mjs";
import { topDownModeStore, useTopDownMode } from "./useTopDownMode";

const toWorld = ([x, z]) => {
  const point = simulationToThree({ x, y: 0, z }, CAMPUS_TRAFFIC_COORDINATE_CONFIG);
  return [point.x, point.z];
};
const GROUND_Y = simulationToThree({ x: 0, y: 0, z: 0 }, CAMPUS_TRAFFIC_COORDINATE_CONFIG).y;
const settle = () => topDownModeStore.settle();

function viewFor(camera, roads, entering) {
  const bounds = segmentsBounds(roads.flatMap((road) => road.segments), toWorld);
  if (bounds) return topDownView([bounds.center[0], GROUND_Y, bounds.center[1]], topDownHeight(bounds.extent));
  const controls = camera.controlsRef.current;
  if (entering || !controls) return topDownView(CAMPUS_TOP_DOWN.target, CAMPUS_TOP_DOWN.height);
  // 자유 카메라 키를 뗐을 때: 보던 곳 바로 위로, 거리는 그대로
  const { x, y, z } = controls.target;
  return topDownView([x, y, z], Math.min(450, Math.max(80, controls.object.position.distanceTo(controls.target))));
}

// 도로 통제 모드의 카메라: 들어가면 캠퍼스(챗봇 제안이 있으면 그 도로들) 위로 날아가 수직으로 묶고, 자유 카메라 키를 누르는 동안 풀었다가
// 떼면 보던 곳 위로 되돌아온다. 모드가 끝나면 전체 시점으로 간다. camera는 useCampusCamera 결과다(렌더마다 새 객체라 ref로 읽는다).
export function useRoadControlCamera(camera) {
  const mode = useTopDownMode();
  const { roads } = useRestrictionPreview();
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const wasActive = useRef(false);

  useEffect(() => {
    if (!mode.active) return undefined;
    const mac = isMacPlatform();
    const down = (event) => { if (isFreeCameraKey(event, mac)) topDownModeStore.setFree(true); };
    const up = (event) => { if (isFreeCameraKey(event, mac)) topDownModeStore.setFree(false); };
    const release = () => topDownModeStore.setFree(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [mode.active]);

  // 챗봇이 새 도로를 제안하면 그 도로들 위로 다시 날아간다
  useEffect(() => {
    if (roads.length > 0) topDownModeStore.unsettle();
  }, [roads]);

  useEffect(() => {
    if (!mode.active) {
      if (wasActive.current) cameraRef.current.goHome();
      wasActive.current = false;
      return;
    }
    const entering = !wasActive.current;
    wasActive.current = true;
    if (mode.free || mode.settled) return;
    const flying = cameraRef.current.flyToView(viewFor(cameraRef.current, roads, entering), { onFinish: settle, onCancel: settle });
    if (!flying) settle();
  }, [mode.active, mode.free, mode.settled, roads]);
}
