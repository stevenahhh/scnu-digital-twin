// 대기 화면(에어샷): 입력이 IDLE_TIMEOUT_MS 동안 없으면 1초 크로스페이드 뒤 드론 카메라가 캠퍼스 위를 끝없이 돈다.
// 이 모듈은 3D·DOM 없이 궤도와 타이머만 다룬다. 카메라를 실제로 움직이는 쪽은 useIdleAirshot.mjs다.
import { CAMERA_PRESETS, OVERVIEW_PRESET_ID } from "../camera/cameraPresets.mjs";

export const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
export const AIRSHOT_FADE_MS = 1000;
export const AIRSHOT_LAP_MS = 120_000;

// 입력이 있었다고 보는 이벤트(대기 타이머를 다시 잰다). 대기 화면을 끝내는 것은 지도 클릭과 키 입력이다(AirshotLayer, useIdleAirshot).
export const IDLE_ACTIVITY_EVENTS = Object.freeze(["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]);

const OVERVIEW = CAMERA_PRESETS.find((preset) => preset.id === OVERVIEW_PRESET_ID);

// 전체 시점이 바라보는 캠퍼스 중심을 도는 궤도(장면 단위). 반지름과 높이는 한 바퀴에 2번·3번 출렁여 드론처럼 보이고,
// 출렁임의 주기가 바퀴의 정수 분의 1이라 한 바퀴 끝이 다음 바퀴 처음과 이어진다.
export const AIRSHOT_ORBIT = Object.freeze({
  center: OVERVIEW.target,
  radius: 300,
  height: 170,
  radiusSwing: 40,
  heightSwing: 25,
  lapMs: AIRSHOT_LAP_MS,
});

// elapsedMs 시점의 카메라 { position, target }. 0에서 전체 시점과 같은 방위(남쪽, +z)에서 출발해 시계 반대 방향으로 돈다.
export function airshotView(elapsedMs, orbit = AIRSHOT_ORBIT) {
  const angle = (2 * Math.PI * (elapsedMs % orbit.lapMs)) / orbit.lapMs;
  const radius = orbit.radius + orbit.radiusSwing * Math.sin(2 * angle);
  const height = orbit.height + orbit.heightSwing * Math.sin(3 * angle);
  const [x, y, z] = orbit.center;
  return {
    position: [x + radius * Math.sin(angle), y + height, z + radius * Math.cos(angle)],
    target: [x, y, z],
  };
}

// 마지막 입력 뒤 timeoutMs가 지나면 onIdle을 한 번 부른다. poke()가 시계를 다시 맞추고, stop()은 멈춘다.
export function createIdleTimer({ timeoutMs = IDLE_TIMEOUT_MS, onIdle, schedule = setTimeout, cancel = clearTimeout }) {
  let timer = null;
  const stop = () => {
    if (timer !== null) cancel(timer);
    timer = null;
  };
  return {
    poke() {
      stop();
      timer = schedule(() => {
        timer = null;
        onIdle();
      }, timeoutMs);
    },
    stop,
  };
}
