import { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, Navigation, X } from "lucide-react";
import { Alert } from "../ui/Alert.jsx";
import { Button } from "../ui/Button.jsx";
import { SectionHeader } from "../ui/SectionHeader.jsx";
import { Spinner } from "../ui/Spinner.jsx";
import { StatusBadge } from "../ui/StatusBadge.jsx";
import { SearchField } from "../components/SearchField.jsx";
import { describeRoute, endpointFromEntry } from "./campusRoute.mjs";
import { campusRouteStore, useCampusRoute } from "./campusRouteStore";

const ROLES = Object.freeze([
  { role: "from", label: "출발", placeholder: "출발 건물 검색" },
  { role: "to", label: "도착", placeholder: "도착 건물 검색" },
]);

function EndpointRow({ role, label, placeholder, endpoint, candidates, selected }) {
  const choose = (entry) => campusRouteStore.setEndpoint(role, endpointFromEntry(entry));
  return (
    <div data-qa={`route-${role}`} className="flex flex-col gap-1">
      <span className="text-caption text-ink-muted">{label}</span>
      {endpoint ? (
        <div className="flex h-10 items-center justify-between gap-2 rounded-control border border-hairline bg-surface-2 pl-3">
          <span data-qa={`route-${role}-name`} className="min-w-0 truncate text-body font-medium text-ink">{endpoint.name}</span>
          <Button variant="ghost" size="sm" iconOnly label={`${label} 지우기`} icon={<X aria-hidden="true" className="h-4 w-4" />} onClick={() => campusRouteStore.setEndpoint(role, null)} />
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <SearchField registry={candidates} onPick={choose} placeholder={placeholder} label={`${label} 건물 검색`} storage={null} className="w-full" />
          {selected && (
            <Button variant="ghost" size="sm" data-qa={`route-${role}-selected`} className="self-start" onClick={() => choose(selected)}>
              {`선택한 건물: ${selected.displayName || selected.elementId}`}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function RouteResult({ status, route, error }) {
  if (status === "pending" || status === "loading") return <Spinner label="경로를 찾는 중" />;
  if (status === "same") return <p className="text-caption text-ink-muted">출발과 도착이 같은 건물입니다</p>;
  if (status === "error") return <Alert tone="danger" source="campus-route" title="경로를 찾지 못했습니다" message={error} />;
  if (status !== "ready" || !route) return <p className="text-caption text-ink-muted">출발과 도착 건물을 고르면 지도에 경로를 표시합니다</p>;
  const text = describeRoute(route);
  return (
    <div className="flex flex-col gap-1">
      <p data-qa="route-summary" className="flex flex-wrap items-center gap-2 text-body font-medium text-ink">
        <Navigation aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        {`${text.distance} · ${text.duration}`}
        <StatusBadge tone="estimate">{text.estimate}</StatusBadge>
      </p>
      {route.basis && <p className="break-keep text-caption text-ink-muted">{route.basis}</p>}
    </div>
  );
}

// 건물 간 길찾기 카드(두 화면 공용, HUD의 길찾기 단추가 연다). 출발·도착 건물을 고르면 3D 장면의 CampusRouteLayer가
// 경로를 받아 땅 위에 그린다. 도보·차량을 나누지 않고 경로 하나만 보여 준다. 거리와 시간은 추정값이다.
// onRouteReady(ids)는 새 경로가 도착했을 때 한 번 불린다(HUD가 두 건물을 한 화면에 담도록 카메라를 옮긴다).
// compact(폰): 경로가 나오면 카드를 한 줄 요약으로 접어 지도의 경로를 가리지 않는다. `수정`으로 다시 펼친다.
export function RoutePlanner({ registry, selectedId = null, onClose, onRouteReady, compact = false, className }) {
  const { from, to, status, route, error } = useCampusRoute();
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setEditing(false);
    if (route && from && to) onRouteReady?.([from.elementId, to.elementId]);
    // 경로가 바뀔 때만 날아간다. 콜백이나 출발·도착 객체만 바뀌었다고 카메라를 다시 움직이지 않는다.
  }, [route]);
  const candidates = useMemo(() => {
    const list = registry instanceof Map ? [...registry.values()] : registry ?? [];
    return list.filter((entry) => entry.elementId?.startsWith("BLD_") && Array.isArray(entry.position));
  }, [registry]);
  const selected = candidates.find((entry) => entry.elementId === selectedId) ?? null;
  const endpoints = { from, to };
  const surface = `rounded-control border border-hairline bg-surface-1 p-3 text-ink shadow-popover ${className ?? ""}`;

  if (compact && route && from && to && !editing) {
    const text = describeRoute(route);
    return (
      <section data-qa="route-planner" data-compact="true" aria-label="길찾기" className={`flex items-center gap-2 ${surface}`}>
        <Navigation aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-medium">{`${from.name} → ${to.name}`}</span>
          <span data-qa="route-summary" className="flex items-center gap-1 text-caption text-ink-muted">
            {`${text.distance} · ${text.duration}`}
            <StatusBadge tone="estimate">{text.estimate}</StatusBadge>
          </span>
        </div>
        <Button size="sm" variant="secondary" data-qa="route-edit" onClick={() => setEditing(true)}>수정</Button>
        <Button variant="ghost" size="sm" iconOnly label="길찾기 닫기" icon={<X aria-hidden="true" className="h-4 w-4" />} onClick={onClose} />
      </section>
    );
  }
  return (
    <section data-qa="route-planner" aria-label="길찾기" className={`flex flex-col gap-3 ${surface}`}>
      <div className="flex items-center justify-between gap-2">
        <SectionHeader level={3} title="길찾기" />
        <Button variant="ghost" size="sm" iconOnly label="길찾기 닫기" icon={<X aria-hidden="true" className="h-4 w-4" />} onClick={onClose} />
      </div>
      {ROLES.map((item) => (
        <EndpointRow
          key={item.role}
          {...item}
          endpoint={endpoints[item.role]}
          candidates={candidates}
          selected={selected && endpoints.from?.elementId !== selected.elementId && endpoints.to?.elementId !== selected.elementId ? selected : null}
        />
      ))}
      {(from || to) && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" data-qa="route-swap" icon={<ArrowUpDown aria-hidden="true" className="h-4 w-4" />} onClick={campusRouteStore.swap}>
            출발·도착 바꾸기
          </Button>
          <Button size="sm" variant="ghost" data-qa="route-clear" onClick={campusRouteStore.clear}>경로 지우기</Button>
        </div>
      )}
      <RouteResult status={status} route={route} error={error} />
    </section>
  );
}
