import { useEffect, useRef, useState } from "react";
import { Clock3, Pause, Play } from "lucide-react";
import { Button } from "../ui/Button.jsx";
import { StatusBadge } from "../ui/StatusBadge.jsx";
import { cx } from "../ui/cx.mjs";
import {
  MINUTES_PER_DAY,
  PLAY_INTERVAL_MS,
  PLAY_STEP_MINUTES,
  formatMinuteOfDay,
  minuteForKey,
  stepMinuteOfDay,
  wrapMinuteOfDay,
} from "../weather/sceneClock.mjs";
import { parseSceneDate, parseTypedTime } from "./timeControl.mjs";

export const TIME_SLIDER_LABEL = "시각 (KST)";

const SURFACE = "pointer-events-auto rounded-card border border-hairline bg-surface-1 px-3 py-2.5 shadow-popover";
const FIELD = cx(
  "min-h-8 rounded-control border border-hairline-strong bg-surface-1 px-2 text-caption tabular-nums text-ink",
  "[@media(pointer:coarse)]:min-h-11 aria-[invalid=true]:border-danger",
);
const HEADING = "flex min-w-0 items-center gap-1.5 text-caption font-medium text-ink-muted";
const ICON = "h-3.5 w-3.5";
const READOUT = "text-body font-semibold tabular-nums text-ink";
// 눈금: 데스크톱은 0..24시 25개, 폰은 0/6/12/18/24만. 12px, 4.5:1 이상(ink-muted).
const HOURS = Array.from({ length: 25 }, (_, hour) => hour);
const TICKS = "mt-1 flex justify-between text-[12px] font-medium tabular-nums text-ink-muted";

// 장면 시각을 정하는 하나뿐인 조작: 날짜, 직접 입력한 시각, `지금`(실측으로 돌아감), 0..1439분 슬라이더와 시간 눈금.
// 키보드: 화살표 ±1분, Shift+화살표 ±10분, PageUp/PageDown ±60분, Home/End 0시/23:59(sceneClock.minuteForKey).
export function TimeSlider({
  minuteOfDay,
  onMinuteChange,
  dateValue,
  onDateChange,
  onNow,
  playing = false,
  onPlayingChange,
  live = false,
  caption = null,
  className = "",
}) {
  const minuteRef = useRef(minuteOfDay);
  const [typed, setTyped] = useState(null);
  const timeLabel = formatMinuteOfDay(minuteOfDay);
  useEffect(() => {
    minuteRef.current = minuteOfDay;
  }, [minuteOfDay]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => {
      onMinuteChange(stepMinuteOfDay(minuteRef.current, PLAY_STEP_MINUTES));
    }, PLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [onMinuteChange, playing]);

  const handleKeyDown = (event) => {
    const next = minuteForKey(wrapMinuteOfDay(minuteOfDay), event);
    if (next === null) return;
    event.preventDefault();
    onMinuteChange(next);
  };

  // 잘못된 시각(예: 25:99)은 슬라이더를 움직이지 않고 입력 칸만 aria-invalid로 표시한다.
  const handleTyped = (event) => {
    const text = event.target.value;
    const minute = parseTypedTime(text);
    setTyped({ text, invalid: minute === null });
    if (minute !== null) onMinuteChange(minute);
  };
  const typedInvalid = Boolean(typed?.invalid);

  return (
    <section aria-label="시간 조절" data-qa="time-slider" className={cx(SURFACE, className)}>
      <div className="flex items-center justify-between gap-3">
        <div className={HEADING}>
          <Clock3 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{TIME_SLIDER_LABEL}</span>
          {live && <StatusBadge tone="success">실측</StatusBadge>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span data-qa="time-slider-value" className={READOUT}>{timeLabel}</span>
          {onNow && (
            <Button size="sm" data-qa="time-now" onClick={onNow} aria-pressed={live}>
              지금
            </Button>
          )}
          <Button
            size="sm"
            iconOnly
            label={playing ? "시간 일시정지" : "시간 재생"}
            aria-pressed={playing}
            icon={playing
              ? <Pause aria-hidden="true" className={ICON} />
              : <Play aria-hidden="true" className={ICON} />}
            onClick={() => onPlayingChange(!playing)}
          />
        </div>
      </div>
      {onDateChange && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="장면 날짜"
            value={dateValue}
            onChange={(event) => {
              const parts = parseSceneDate(event.target.value);
              if (parts) onDateChange(parts);
            }}
            className={FIELD}
          />
          <input
            type="time"
            step={60}
            aria-label="장면 시각 입력"
            aria-invalid={typedInvalid ? "true" : "false"}
            value={typedInvalid ? typed.text : timeLabel}
            onChange={handleTyped}
            onBlur={() => setTyped(null)}
            className={FIELD}
          />
        </div>
      )}
      <input
        type="range"
        min={0}
        max={MINUTES_PER_DAY - 1}
        step={1}
        value={wrapMinuteOfDay(minuteOfDay)}
        aria-label={TIME_SLIDER_LABEL}
        aria-valuetext={timeLabel}
        onChange={(event) => onMinuteChange(Number(event.target.value))}
        onKeyDown={handleKeyDown}
        className="time-range mt-2 w-full accent-[var(--colors-primary)]"
      />
      <div className={TICKS} aria-hidden="true">
        {HOURS.map((hour) => (
          <span key={hour} className={hour % 6 === 0 ? undefined : "hidden sm:inline"}>
            {String(hour).padStart(2, "0")}
          </span>
        ))}
      </div>
      {caption && <div className="mt-2 border-t border-hairline pt-2">{caption}</div>}
    </section>
  );
}
