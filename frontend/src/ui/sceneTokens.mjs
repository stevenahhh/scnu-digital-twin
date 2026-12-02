// 3D 장면(three.js)은 CSS 변수를 읽을 수 없어, tokens.css의 강조색에서 나온 값을 여기서 한 번만 적는다.
// DOM의 --colors-primary와 장면의 선택색이 같은 색조를 쓰도록 이 값만 바꾸고 tokens.css와 함께 맞춘다.

// --colors-primary와 같은 값.
export const ACCENT_HEX = "#5e6ad2";
// 선택된 건물·방에 입히는 색. 강조색 그대로다.
export const SELECTION_HEX = ACCENT_HEX;
// 마우스를 올린 건물 쪽으로 옮겨 가는 옅은 색: 강조색 35% + 흰색 65%.
export const HOVER_HEX = "#c7cbef";
// 긴급차량 차체: --colors-emergency와 같은 값. 강조색이 아니라 상태를 뜻하는 의미색이다.
export const EMERGENCY_HEX = "#ff3b30";
// 위험(danger) 단계의 교통 객체 차체·고리: --colors-risk-danger와 같은 값. 긴급차량(EMERGENCY_HEX)과 색조가 다르다.
export const RISK_DANGER_HEX = "#b5179e";
// 경고(warning) 단계의 교통 객체 차체·고리. 장면에서만 쓰는 상태색이다.
export const RISK_WARNING_HEX = "#f59e0b";
// 교통망 디버그 층의 차량 차로: --colors-vehicle-lane과 같은 값. 조작 대상이 아니므로 강조색을 쓰지 않는다.
export const VEHICLE_LANE_HEX = "#1e88e5";
// 캠퍼스 바깥 먼 땅(지평선 띠)의 색: 바깥 지형의 숲·밭 평균에 맞춘 어두운 녹회색. 안개가 덮어 하늘색으로 이어진다.
export const FAR_GROUND_HEX = "#4b5646";
// 비·눈 입자(weather/PrecipitationLayer). 빗줄기는 흐린 하늘에 묻히는 옅은 청회색, 눈송이는 거의 흰색이다.
export const RAIN_HEX = "#c9d6e2";
export const SNOW_HEX = "#f8fafc";
// 선택 밖 건물을 흐리게 할 때의 검은 막 투명도(--colors-dim의 알파와 같다).
export const DIM_ALPHA = 0.2;

// 장면 재질색은 선형(three ColorManagement)이다. DESIGN.md의 dim(rgba(0,0,0,0.2) 막)은 화면(sRGB) 값을 20% 낮추므로,
// 선형 채널을 sRGB로 바꿔 (1 - alpha)를 곱하고 다시 선형으로 돌린다. 선형에 0.8을 바로 곱하면 화면에서는 약 10%만 어두워진다.
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function dimLinearChannel(channel, alpha = DIM_ALPHA) {
  return toLinear(toSrgb(channel) * (1 - alpha));
}

// 옥상 태양광 편집 장면(RoofEditorScene)의 색. 의미가 같은 DOM 토큰이 있으면 그 값을 따른다.
export const ROOF_SCENE = Object.freeze({
  massFill: "#415675",
  massEdge: "#4b6182",
  ground: "#0b1220",
  footprint: "#526277",
  obstacle: "#94a3b8",
  // 설치 가능 구역: 편집기 범례와 같은 색.
  installZone: "#ef4444",
  // 배열 판: 기본은 강조색, 선택은 경고색, 배치 오류는 위험색. 꼭짓점 손잡이는 그 옅은 색.
  arraySelected: "#f59e0b",
  arrayInvalid: "#ef4444",
  handle: "#fde68a",
  handleInvalid: "#fecaca",
  skyLight: "#e0f2fe",
  groundLight: "#1e293b",
  gridMajor: "#475569",
  gridMinor: "#1e293b",
});

// D4 층·강의실 장면의 상자 색. 선택은 강조색(SELECTION_HEX), 나머지는 장면 전용 재질색이다.
export const D4_SCENE = Object.freeze({
  roomIdle: "#b96858",
  roomUtility: "#cbd0d8",
  floorIdle: "#c7cdd6",
  terrace: "#5499ae",
  lift: "#dbb24f",
  slab: "#a6a8a6",
  corridor: "#dcd7cb",
  wall: "#eee8da",
  rail: "#657b80",
  glazing: "#90b3bd",
  desk: "#d7b98d",
  seat: "#496665",
  equipment: "#273d46",
});
