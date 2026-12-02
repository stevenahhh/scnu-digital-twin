import { useEffect, useState } from "react";
import { Alert } from "../../ui/Alert.jsx";
import { StatusBadge } from "../../ui/StatusBadge.jsx";
import { useSimulationSocket } from "../hooks/useSimulationSocket";
import { simulationStore } from "../stores/simulationStore";
import { createRiskToastState, dismissRiskToast, expireRiskToasts, ingestRiskEvents } from "../utils/riskToastCore.mjs";

const EXPIRY_TICK_MS = 500;
const SIMULATION_NOTE = "실제 사고가 아닌 교통 시뮬레이션 결과입니다.";

// App.jsx가 로그인한 모든 화면(관리자·학생) 위에 하나만 띄운다.
export function SimulationRiskToaster() {
  useSimulationSocket();
  const [state, setState] = useState(() => ingestRiskEvents(createRiskToastState(), simulationStore.getState().riskEvents, Date.now()));

  useEffect(() => simulationStore.subscribe(() => {
    setState((current) => ingestRiskEvents(current, simulationStore.getState().riskEvents, Date.now()));
  }), []);

  const visible = state.toasts.length > 0;
  useEffect(() => {
    if (!visible) return undefined;
    const timer = window.setInterval(() => setState((current) => expireRiskToasts(current, Date.now())), EXPIRY_TICK_MS);
    return () => window.clearInterval(timer);
  }, [visible]);

  return (
    <div data-qa="simulation-risk-toasts" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-modal flex flex-col items-center gap-2 px-4">
      {state.toasts.map((toast) => (
        <Alert
          key={toast.key}
          tone={toast.tone}
          source="simulation-risk"
          data-level={toast.level}
          className="pointer-events-auto w-full max-w-sm shadow-popover"
          title={(
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="sample">{toast.source}</StatusBadge>
              <span>{toast.title}</span>
            </span>
          )}
          message={(
            <>
              {toast.extra ? `${toast.message} 외 ${toast.extra}건` : toast.message}
              <span className="block text-caption text-ink-muted">{SIMULATION_NOTE}</span>
            </>
          )}
          actions={[{ label: "닫기", onClick: () => setState((current) => dismissRiskToast(current, toast.key)) }]}
        />
      ))}
    </div>
  );
}
