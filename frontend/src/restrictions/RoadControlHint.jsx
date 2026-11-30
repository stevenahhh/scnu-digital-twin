import { Map as MapIcon, Move3d } from "lucide-react";
import { Button } from "../ui/Button.jsx";
import { freeCameraKeyLabel, isMacPlatform } from "../camera/topDownMode.mjs";
import { topDownModeStore, useTopDownMode } from "../camera/useTopDownMode";

// 도로 통제 모드 안내: 지도 위 가운데에 지금 시점과 자유 카메라 키(Mac Command, 그 밖 Alt)를 알린다.
// 통제 패널에서 켠 모드면 끝내기 단추를 둔다(챗봇 확인으로 켜진 모드는 확인이 끝나면 저절로 끝난다).
export function RoadControlHint({ insetRight }) {
  const mode = useTopDownMode();
  if (!mode.active) return null;
  const key = freeCameraKeyLabel(isMacPlatform());
  const Icon = mode.free ? Move3d : MapIcon;
  return (
    <div className="pointer-events-none absolute left-0 top-24 z-[6] flex justify-center px-4" style={{ right: insetRight }}>
      <section
        data-qa="road-control-hint"
        data-free={mode.free ? "true" : "false"}
        aria-live="polite"
        className="pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-3 rounded-control border border-hairline bg-surface-1 px-3 py-2 text-ink shadow-popover"
      >
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-col">
          <p className="text-body font-semibold">{mode.free ? "자유 시점" : "도로 통제 모드 · 위에서 내려다보기"}</p>
          <p className="break-keep text-caption text-ink-muted">
            {mode.free ? `${key} 키를 떼면 다시 위에서 내려다봅니다` : `${key} 키를 누르고 있는 동안 자유롭게 돌려 볼 수 있습니다`}
          </p>
        </div>
        {mode.reasons.includes("panel") && (
          <Button size="sm" variant="secondary" data-qa="road-control-exit" onClick={() => topDownModeStore.exit("panel")}>모드 끝내기</Button>
        )}
      </section>
    </div>
  );
}
