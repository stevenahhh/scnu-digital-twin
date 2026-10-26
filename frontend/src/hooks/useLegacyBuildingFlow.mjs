import { useCallback, useState } from "react";
import { isD4ElementId } from "../utils/d4BuildingData.mjs";

const buildingCodeOf = (elementId) => elementId.slice("BLD_".length);

// Legacy 3D 캠퍼스에서 건물을 고르는 흐름: 메시 클릭, 근접(줌인), D4 상세 진입·복귀, 미기후 탭.
// selection은 useSelectionState, popup은 usePopupData, panel은 { activeTab, setActiveTab, setIsPanelOpen }이다.
// 탭은 사용자가 고른 것을 지킨다. 미기후 탭만 이 흐름이 열고 닫는다.
export function useLegacyBuildingFlow({ selection, popup, panel, activePresetRef, onSectionExit }) {
  const [buildingViewMode, setBuildingViewMode] = useState("campus");
  const [editorRequest, setEditorRequest] = useState(null);
  const { activeTab, setActiveTab, setIsPanelOpen } = panel;
  const { selectBuilding, highlight, clearSelection, selectedBuildingId } = selection;

  const handleSelect = useCallback((name) => {
    highlight(name);
    popup.clear();
  }, [highlight, popup.clear]);

  const openD4Section = useCallback((request = null) => {
    setEditorRequest(request);
    clearSelection();
    popup.clear();
    setBuildingViewMode("section");
    setIsPanelOpen(false);
  }, [clearSelection, popup.clear, setIsPanelOpen]);

  const exitD4Section = useCallback(() => {
    setBuildingViewMode("campus");
    setIsPanelOpen(true);
    setEditorRequest(null);
    onSectionExit();
  }, [onSectionExit, setIsPanelOpen]);

  const showMicroclimate = useCallback((elementId) => {
    setActiveTab("microclimate");
    setIsPanelOpen(true);
    popup.load(elementId);
  }, [popup.load, setActiveTab, setIsPanelOpen]);

  const handleBuildingClick = useCallback((obj) => {
    const elementId = obj?.parent?.name && obj.parent.name !== "Scene" ? obj.parent.name : obj?.name;
    if (!elementId || !elementId.startsWith("BLD_")) {
      popup.clear();
      return undefined;
    }
    const buildingId = buildingCodeOf(elementId);
    selectBuilding({
      elementId,
      buildingId,
      displayName: obj?.userData?.buildingName ?? obj?.name ?? buildingId,
      title: obj?.userData?.buildingLabel ?? obj?.userData?.buildingName ?? obj?.name ?? buildingId,
    });
    if (isD4ElementId(elementId)) {
      openD4Section();
      return undefined;
    }
    return showMicroclimate(elementId);
  }, [openD4Section, popup.clear, selectBuilding, showMicroclimate]);

  const handleD4Enter = useCallback(() => {
    if (buildingViewMode === "campus") openD4Section();
  }, [buildingViewMode, openD4Section]);

  // 카메라가 건물에 가까이 가면(자유 줌·궤도) 그 건물의 미기후를 연다. 기본 현황·미기후 탭에서만 그렇게 하고,
  // 시점 버튼으로 간 자리에서는 열지 않는다. 모든 건물에서 멀어지면(anchor === null) 미기후를 접는다.
  const handleBuildingProximity = useCallback((anchor) => {
    if (anchor && activePresetRef.current) return;
    if (!anchor) {
      if (activeTab === "microclimate") {
        setActiveTab("dashboard");
        clearSelection();
        popup.clear();
      }
      return;
    }
    const { elementId } = anchor;
    if (!elementId?.startsWith("BLD_") || isD4ElementId(elementId) || buildingViewMode !== "campus") return;
    if (activeTab !== "dashboard" && activeTab !== "microclimate") return;
    const buildingId = buildingCodeOf(elementId);
    if (activeTab === "microclimate" && selectedBuildingId === buildingId) return;
    selectBuilding({ elementId, buildingId, displayName: anchor.displayName ?? anchor.name ?? buildingId });
    showMicroclimate(elementId);
  }, [activePresetRef, activeTab, buildingViewMode, clearSelection, popup.clear, selectBuilding,
    selectedBuildingId, setActiveTab, showMicroclimate]);

  const closeMicroclimate = useCallback(() => {
    setActiveTab("dashboard");
    clearSelection();
    popup.clear();
  }, [clearSelection, popup.clear, setActiveTab]);

  // 다른 탭에 갔다가 돌아와도 고른 건물의 미기후를 다시 연다. 받아 둔 값이 없으면 지금 건물로 조회한다.
  const openMicroclimateTab = useCallback(() => {
    if (!popup.data && !popup.loading && !popup.error && selectedBuildingId) {
      showMicroclimate(`BLD_${selectedBuildingId}`);
      return;
    }
    setActiveTab("microclimate");
  }, [popup.data, popup.error, popup.loading, selectedBuildingId, setActiveTab, showMicroclimate]);

  return {
    buildingViewMode, editorRequest, handleSelect, openD4Section, exitD4Section,
    handleBuildingClick, handleD4Enter, handleBuildingProximity, closeMicroclimate, openMicroclimateTab,
  };
}
