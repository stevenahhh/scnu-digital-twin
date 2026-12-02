// 장면 날씨 연출 중 하늘·조명 배율(useSceneWeather의 mapSceneWeather) 밖의 것: 흐린 하늘의 회색 정도와 비·눈·진눈깨비 입자.
// 강수량에서 입자 밀도로, 운량에서 회색 정도로 가는 매핑은 가정한 값(ASSUMED)이고 측정값이 아니다.

// KMA PTY: 0 없음, 1 비, 2 비/눈, 3 눈, 5 빗방울, 6 빗방울/눈날림, 7 눈날림.
const PTY_KIND = { 1: "rain", 2: "sleet", 3: "snow", 5: "rain", 6: "sleet", 7: "snow" };
export const precipitationKindFromPty = (pty) => PTY_KIND[pty] ?? null;

// WMO weather_code: 51..67 이슬비·비(어는 비 포함), 80..82 소나기, 95..99 뇌우, 71..77·85..86 눈.
export function precipitationKindFromWmo(code) {
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) return "rain";
  return null;
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
// 운량 40 %까지는 맑은 하늘 그대로, 100 %에서 완전히 흐린 회색. 강수량 2 mm/h면 가장 굵은 비·눈.
const OVERCAST_FROM = 0.4;
const HEAVY_PRECIPITATION_MM = 2;

export function mapWeatherEffects(observation) {
  if (!observation) return { overcast: 0, precipitationKind: null, precipitationIntensity: 0 };
  const amount = Math.max(0, observation.precipitation ?? 0);
  const kind = amount > 0 ? observation.kind ?? (observation.snow ? "snow" : "rain") : null;
  return {
    overcast: smoothstep(OVERCAST_FROM, 1, observation.cloudCover ?? 0),
    precipitationKind: kind,
    precipitationIntensity: kind ? clamp(0.25 + (0.75 * amount) / HEAVY_PRECIPITATION_MM, 0, 1) : 0,
  };
}

// 관리자가 시뮬레이션 탭에서 고르는 하늘 연출. 관측이 아니라 연출용 시나리오다.
const override = (cloudCover, precipitation, kind) => Object.freeze({
  source: "override", cloudCover, precipitation, snow: kind === "snow", kind, visibility: null, isDay: null,
});
export const SKY_OVERRIDES = Object.freeze({
  clear: override(0.05, 0, null),
  overcast: override(1, 0, null),
  rain: override(1, 2, "rain"),
  snow: override(1, 1.5, "snow"),
});

// 입자 수: 종류별 최대 수 x 세기 x 품질 단계(낮음은 후처리 없는 가벼운 단계라 크게 줄인다).
const MAX_PARTICLES = { rain: 9000, sleet: 8000, snow: 9000 };
const QUALITY_SHARE = { low: 0.35, medium: 0.65, high: 1 };
export function precipitationParticleCount(kind, intensity, quality = "medium") {
  if (!kind || !(intensity > 0)) return 0;
  return Math.round(MAX_PARTICLES[kind] * clamp(intensity, 0, 1) * (QUALITY_SHARE[quality] ?? QUALITY_SHARE.medium));
}

// 카메라가 보는 지점을 가운데로 둔 입자 상자(장면 단위). 멀리서 보면 넓게, 가까이 보면 좁고 촘촘하게.
export function precipitationVolume(cameraDistance) {
  const halfWidth = clamp(cameraDistance * 0.8, 60, 420);
  return { halfWidth, height: halfWidth * 1.2 };
}
