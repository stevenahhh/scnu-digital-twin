import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { D4_ROOF_SCENARIO_FIXTURE } from "../domain/fixtures/d4RoofScenarioFixture.mjs";
import { createInstallationPlanClient } from "../installations/installationPlanApi.mjs";
import {
  loadInstallationPlanEditorDocument,
  saveInstallationPlanEditor,
} from "../installations/installationPlanEditorApi.mjs";
import { loadEnergyEditorDocument, saveEnergyScenario, toScenarioPayload } from "./energyScenarioApi.mjs";
import { RoofEditorControls } from "./RoofEditorControls";
import { RoofEditorScene } from "./RoofEditorScene";
import {
  addArray,
  clearArrays,
  createRoofEditorState,
  deleteSelectedArray,
  dismissInvalidPreview,
  moveSelectedArray,
  placeNextArray,
  replaceScenarioArrays,
  selectArray,
  summarizeLayout,
  undoLatestEdit,
  updateSelectedArray,
} from "./roofEditorState.mjs";
import { toKoreanEnergyError } from "../shared/energyErrorMessages.mjs";
import { WEATHER_API_URL } from "../../../simulation/utils/apiConfig.js";
import { authorizedFetch } from "../../../auth/session.mjs";
import { ROOF_SCENE } from "../../../ui/sceneTokens.mjs";

const LEGEND_CLASS = [
  "pointer-events-none absolute left-3 top-16 z-10 flex items-center gap-2 rounded-control",
  "border border-hairline bg-surface-1 px-3 py-2 text-caption text-ink sm:left-4 sm:top-20",
].join(" ");

const DEFAULT_SCENARIO_ID = "D4-scenario-south-2x8";
const initialStatus = { busy: false, kind: "idle", message: "" };
// 자동 배치는 배열을 이 간격으로 하나씩 놓아 화면에서 채워지는 과정이 보이게 한다.
const AUTO_PLACE_STEP_MS = 450;

export function RoofEditor({
  buildingId = "D4",
  scenarioId = DEFAULT_SCENARIO_ID,
  installationPlanId,
  installationPlanClient,
  onPlanSaved,
  onBackToPlans,
  autoPlaceKey = null,
}) {
  const [editor, setEditor] = useState(() =>
    !installationPlanId && buildingId === "D4" && scenarioId === DEFAULT_SCENARIO_ID
      ? createRoofEditorState(structuredClone(D4_ROOF_SCENARIO_FIXTURE))
      : null,
  );
  const [status, setStatus] = useState(initialStatus);
  const planNameRef = useRef("");
  const requestRef = useRef({ generation: 0, controller: null });
  const apiBase = WEATHER_API_URL;
  const planClient = useMemo(
    () => installationPlanClient ?? createInstallationPlanClient(apiBase),
    [apiBase, installationPlanClient],
  );

  const beginRequest = useCallback(() => {
    requestRef.current.controller?.abort();
    const controller = new AbortController();
    const generation = requestRef.current.generation + 1;
    requestRef.current = { generation, controller };
    return {
      signal: controller.signal,
      isFresh: () =>
        requestRef.current.generation === generation &&
        requestRef.current.controller === controller &&
        !controller.signal.aborted,
    };
  }, []);

  const reload = useCallback(async () => {
    const { signal, isFresh } = beginRequest();
    setEditor(null);
    setStatus({ busy: true, kind: "idle", message: "저장된 배치를 불러오는 중입니다." });
    try {
      if (installationPlanId) {
        const result = await loadInstallationPlanEditorDocument({
          apiBase,
          buildingId,
          installationPlanId,
          client: planClient,
          signal,
        });
        if (!isFresh()) return;
        planNameRef.current = result.plan.name;
        setEditor(createRoofEditorState(result.document));
      } else {
        const document = await loadEnergyEditorDocument(apiBase, buildingId, scenarioId, fetch, { signal });
        if (!isFresh()) return;
        setEditor(createRoofEditorState(document));
      }
      setStatus({ busy: false, kind: "success", message: "저장된 배치를 불러왔습니다." });
    } catch (error) {
      if (isFresh() && error?.name !== "AbortError") {
        setStatus({ busy: false, kind: "error", message: toKoreanEnergyError(error) });
      }
    }
  }, [apiBase, beginRequest, buildingId, installationPlanId, planClient, scenarioId]);

  useEffect(() => {
    reload();
    return () => {
      requestRef.current.generation += 1;
      requestRef.current.controller?.abort();
      requestRef.current.controller = null;
    };
  }, [reload]);
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setEditor((current) => dismissInvalidPreview(current));
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // 원격 명령(energy.rooftop auto)의 자동 배치: 불러오기가 끝난 뒤 배치를 비우고 규칙을 지키는 자리에 배열을 차례로 놓는다.
  // 저장은 하지 않는다. 사용자가 `저장`을 누르기 전까지 서버의 계획은 그대로다.
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const autoPlacedRef = useRef(null);
  const loaded = Boolean(editor) && !status.busy;
  useEffect(() => {
    if (!autoPlaceKey || !loaded || autoPlacedRef.current === autoPlaceKey) return undefined;
    autoPlacedRef.current = autoPlaceKey;
    const apply = (next) => {
      editorRef.current = next;
      setEditor(next);
    };
    apply(clearArrays(editorRef.current));
    setStatus({ busy: false, kind: "idle", message: "패널을 자동으로 배치하는 중입니다." });
    const timer = window.setInterval(() => {
      const next = placeNextArray(editorRef.current);
      if (next) {
        apply(next);
        return;
      }
      window.clearInterval(timer);
      setStatus({ busy: false, kind: "success", message: "자동 배치를 마쳤습니다. 저장하기 전에는 서버에 반영되지 않습니다." });
    }, AUTO_PLACE_STEP_MS);
    return () => window.clearInterval(timer);
  }, [autoPlaceKey, loaded]);

  const save = async () => {
    if (!editor.canSave || editor.violations.length) return;
    const { signal, isFresh } = beginRequest();
    setStatus({ busy: true, kind: "idle", message: "배치를 저장하는 중입니다." });
    try {
      let scenario;
      if (installationPlanId) {
        scenario = await saveInstallationPlanEditor({
          client: planClient,
          installationPlanId,
          buildingId,
          name: planNameRef.current,
          arrays: editor.committedArrays,
          modules: editor.modules,
          interPanelGapMeters: editor.layoutRules.interPanelGapMeters,
          signal,
        });
      } else {
        const payload = toScenarioPayload(editor.committedArrays, editor.modules[0]);
        scenario = await saveEnergyScenario(apiBase, editor.scenarioId, payload, authorizedFetch, { buildingId, signal });
      }
      if (!isFresh()) return;
      setEditor((current) => replaceScenarioArrays(current, scenario));
      onPlanSaved?.(scenario);
      setStatus({ busy: false, kind: "success", message: "배치를 저장했습니다." });
    } catch (error) {
      if (isFresh() && error?.name !== "AbortError") {
        setStatus({ busy: false, kind: "error", message: toKoreanEnergyError(error) });
      }
    }
  };

  const selectedArray = editor?.previewArrays.find((item) => item.id === editor.selectedArrayId) ?? null;
  const summary = useMemo(() => (editor ? summarizeLayout(editor) : null), [editor]);

  if (!editor) {
    return (
      <div className="absolute inset-0 grid place-items-center" role={status.kind === "error" ? "alert" : "status"}>
        <span className="rounded-card border border-hairline bg-surface-1 px-3 py-2 text-body text-ink shadow-popover">
          {status.message || "옥상 데이터를 불러오는 중입니다."}
        </span>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex min-h-0 flex-col" aria-label={`${buildingId} 태양광 설치 모드`}>
      <div className="relative min-h-0 min-w-0 flex-1">
        <RoofEditorScene
          state={editor}
          onSelect={(id) => setEditor((current) => selectArray(current, id))}
          onMove={(origin) => setEditor((current) => moveSelectedArray(current, origin))}
        />
        <div className={LEGEND_CLASS}>
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 rounded-control border border-hairline-strong"
            style={{ backgroundColor: ROOF_SCENE.installZone }}
          />
          <span>빨간 면: 설치 가능 구역</span>
        </div>
      </div>
      <RoofEditorControls
        buildingId={buildingId}
        arrays={editor.previewArrays}
        selectedArray={selectedArray}
        summary={summary}
        canSave={editor.canSave && !editor.violations.length}
        canUndo={Boolean(editor.undoArrays)}
        status={status}
        violations={editor.violations}
        onAdd={() => setEditor((current) => addArray(current))}
        onSelect={(id) => setEditor((current) => selectArray(current, id))}
        onUpdate={(changes) => setEditor((current) => updateSelectedArray(current, changes))}
        onDelete={() => setEditor((current) => deleteSelectedArray(current))}
        onUndo={() => setEditor((current) => undoLatestEdit(current))}
        onSave={save}
        onReload={reload}
        onBackToPlans={onBackToPlans}
      />
    </div>
  );
}
