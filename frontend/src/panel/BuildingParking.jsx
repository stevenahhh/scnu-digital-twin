import { useSimulationStore } from "../simulation/stores/simulationStore";
import { SectionHeader } from "../ui/SectionHeader";
import { MetricList } from "../ui/MetricList";

export function BuildingParking({ elementId }) {
  const { status, connectionStatus, statistics } = useSimulationStore();
  const buildings = statistics?.parking_by_building;
  // The simulation server only sends per-building parking when its engine tracks stalls.
  if (!buildings) return null;
  // Some model-only labels retain the SCNU prefix of the GLB node.
  const canonicalId = elementId.replace(/^BLD_SCNU_([A-Z]\d+)$/, "BLD_$1");
  const entry = buildings?.[elementId] ?? buildings?.[canonicalId];
  const simulated = entry?.connected_capacity ?? entry?.capacity;
  let message;
  if (connectionStatus !== "연결됨") message = "교통 시뮬레이션 연결 대기 중";
  else if (status === "stopped") message = "교통 시뮬레이션이 정지되어 있습니다.";
  else if (!entry) message = "이 건물에 연결된 주차 구역이 없습니다.";
  else if (simulated === 0) message = `전체 ${entry.capacity}면 · 주차장 진출입 경로 미연결`;
  else if (!Number.isInteger(entry.capacity) || !Number.isInteger(entry.occupied) ||
           !Number.isInteger(simulated) || simulated > entry.capacity ||
           entry.occupied < 0 || entry.occupied > simulated) message = "주차 현황을 확인할 수 없습니다.";

  return <section aria-label="건물 주차 현황" className="flex flex-col gap-2">
    <SectionHeader level={3} title="주차 현황" />
    {message ? <p className="text-caption text-ink-muted">{message}</p> : (
      <MetricList columns={2} caption={status === "paused" ? "교통 시뮬레이션 추정 · 일시정지" : "교통 시뮬레이션 추정"}
        items={[
          { id: "occupied", label: "주차 중", value: `${entry.occupied}대` },
          { id: "available", label: simulated === entry.capacity ? "빈자리 / 전체" : "빈자리 / 연결 주차면", value: `${simulated - entry.occupied} / ${simulated}면` },
          ...(simulated < entry.capacity ? [{ id: "capacity", label: "건물 전체 주차면", value: `${entry.capacity}면` }] : []),
        ]} />
    )}
  </section>;
}
