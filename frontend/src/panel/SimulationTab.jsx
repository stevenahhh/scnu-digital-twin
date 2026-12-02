import { EstimateValue } from "../ui/EstimateValue.jsx";
import { MetricList } from "../ui/MetricList.jsx";
import { SectionHeader } from "../ui/SectionHeader.jsx";
import { Segmented } from "../ui/Segmented.jsx";
import { SliderRow } from "../ui/SliderRow.jsx";
import { formatNumber } from "../ui/format.mjs";
import { TrafficSafetyPanel } from "../simulation";
import { RestrictionAdminPanel } from "../restrictions/RestrictionAdminPanel.jsx";
import { skyOverrideStore, useSkyOverride } from "../weather/skyOverride.mjs";

const MODE_OPTIONS = [
  { value: "live", label: "실측" },
  { value: "simulation", label: "시뮬레이션" },
];

// 3D 장면의 하늘 연출만 바꾼다(기상 값·계산은 그대로). auto는 실제 날씨를 따른다.
const SKY_OPTIONS = [
  { value: "auto", label: "실제 날씨" },
  { value: "clear", label: "맑음" },
  { value: "overcast", label: "흐림" },
  { value: "rain", label: "비" },
  { value: "snow", label: "눈" },
];

const COMPASS = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
const compassDirection = (degrees) => COMPASS[Math.round(degrees / 45) % COMPASS.length];

// 시뮬레이션 탭: 위는 환경 가정(실측/시뮬레이션, 가상 기온, 태양 위치 추정) 한 묶음, 아래는 교통 시뮬레이션.
// 날짜·시각은 지도 위 시간 조작 하나가 정한다(이 탭에 두 번째 슬라이더는 없다).
export function SimulationTab({ clock, restrictions = null }) {
  const skyOverride = useSkyOverride();
  const bearing = clock.sunBearingDegrees;
  const sunItems = [
    {
      id: "bearing",
      label: "태양 방위",
      value: <EstimateValue value={`${compassDirection(bearing)} ${formatNumber(bearing, 0)}`} unit="°" />,
    },
    { id: "altitude", label: "태양 고도", value: <EstimateValue value={formatNumber(clock.sunAltitudeDegrees, 1)} unit="°" /> },
  ];

  return (
    <>
      <section className="flex flex-col gap-4">
        <SectionHeader title="환경 가정" />
        <Segmented kind="radio" label="기상 값 출처" options={MODE_OPTIONS} value={clock.mode} onChange={clock.setMode} />
        <Segmented
          kind="radio"
          label="하늘 연출"
          options={SKY_OPTIONS}
          value={skyOverride ?? "auto"}
          onChange={(value) => skyOverrideStore.set(value === "auto" ? null : value)}
        />
        {/* 감싸는 칸: 위 제목이 이 슬라이더의 라벨로 읽히지 않게 슬라이더와 라벨만 한 묶음으로 둔다. */}
        <div>
          <SliderRow
            label="온도 조절"
            valueLabel={`${clock.simTemp}°C`}
            min={-10}
            max={40}
            value={clock.simTemp}
            onValueChange={clock.setSimTemp}
          />
        </div>
        <MetricList items={sunItems} caption={`천문 계산 추정 · 장면 ${clock.sceneDate} 기준`} />
      </section>
      {restrictions && <RestrictionAdminPanel restrictions={restrictions} />}
      <TrafficSafetyPanel />
    </>
  );
}
