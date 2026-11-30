import { useEffect, useSyncExternalStore } from "react";
import { topDownModeStore } from "../camera/useTopDownMode";
import { previewRoads } from "./restrictionPreview.mjs";
import { fetchRestrictionTargets } from "./useCampusRestrictions.mjs";

// 챗봇이 관리자 확인을 기다리는 도로 통제 제안. 통제 대상 API의 도로 형상(segments)과 이름을 붙여 장면(깜빡임)과 카메라(확대)가 함께 읽는다.
function createPreviewStore() {
  let state = { roads: [] };
  const listeners = new Set();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(roads) {
      if (roads.length === 0 && state.roads.length === 0) return;
      state = { roads };
      listeners.forEach((listener) => listener());
    },
  };
}

export const restrictionPreviewStore = createPreviewStore();

export function useRestrictionPreview() {
  return useSyncExternalStore(restrictionPreviewStore.subscribe, restrictionPreviewStore.getState, restrictionPreviewStore.getState);
}

// 대상 목록은 서버가 떠 있는 동안 바뀌지 않으므로 한 번만 받는다. 실패하면 다음 확인 때 다시 묻는다.
let targets = null;
const loadTargets = () => {
  targets ??= fetchRestrictionTargets().catch((error) => {
    targets = null;
    throw error;
  });
  return targets;
};

// pendingConfirm(useAssistant)에 도로 통제가 있으면 도로 통제 모드에 들어가고 그 도로들을 미리보기로 올린다.
// 확인이 끝나거나(적용·취소·만료) 다른 제안으로 바뀌면 미리보기를 내리고, 이 확인 때문에 켠 모드만 끈다.
export function useRestrictionPreviewSync(pendingConfirm) {
  useEffect(() => {
    const proposals = previewRoads(pendingConfirm);
    if (proposals.length === 0) return undefined;
    let current = true;
    topDownModeStore.enter("confirm");
    loadTargets()
      .then((body) => {
        if (!current) return;
        const byId = new Map((body?.roads ?? []).map((road) => [road.id, road]));
        restrictionPreviewStore.set(proposals.flatMap((proposal) => {
          const road = byId.get(proposal.targetId);
          return road?.segments?.length ? [{ ...proposal, name: road.name || proposal.targetId, segments: road.segments }] : [];
        }));
      })
      // 대상 목록을 못 받으면 강조 없이 확인 창만 남는다(카메라는 캠퍼스 전체를 위에서 본다).
      .catch(() => {
        if (current) restrictionPreviewStore.set([]);
      });
    return () => {
      current = false;
      restrictionPreviewStore.set([]);
      topDownModeStore.exit("confirm");
    };
  }, [pendingConfirm]);
}
