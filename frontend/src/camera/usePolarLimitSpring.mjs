import { useEffect } from "react";
import { springPolarLimits } from "./topDownMode.mjs";

const polarOf = (controls) => {
  const { position } = controls.object;
  const { target } = controls;
  const dx = position.x - target.x;
  const dy = position.y - target.y;
  const dz = position.z - target.z;
  const radius = Math.hypot(dx, dy, dz);
  return radius > 1e-9 ? Math.acos(Math.min(1, Math.max(-1, dy / radius))) : 0;
};

// OrbitControls의 기울기 범위(limits)를 프레임마다 조금씩 맞춘다. 도로 통제 모드를 켜고 끄거나 비행이 끊겨 범위가 한 번에 바뀌어도
// 카메라가 한 프레임에 서거나 눕지 않고 천천히 범위 안으로 들어간다. 범위가 맞춰지면 멈춘다.
// controls.update()가 change를 내므로 demand 렌더 루프도 그동안 깨어 있다.
export function usePolarLimitSpring(controlsRef, limits) {
  const { minPolarAngle, maxPolarAngle } = limits;
  useEffect(() => {
    let frame = null;
    let last = null;
    const step = (now) => {
      frame = null;
      const controls = controlsRef.current;
      if (!controls?.object) return;
      const delta = last === null ? 1 / 60 : Math.min((now - last) / 1000, 0.1);
      last = now;
      const next = springPolarLimits({ minPolarAngle, maxPolarAngle }, polarOf(controls), 1 - Math.exp(-8 * delta));
      if (controls.minPolarAngle !== next.minPolarAngle || controls.maxPolarAngle !== next.maxPolarAngle) {
        controls.minPolarAngle = next.minPolarAngle;
        controls.maxPolarAngle = next.maxPolarAngle;
        controls.update?.();
      }
      if (!next.settled) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [controlsRef, minPolarAngle, maxPolarAngle]);
}
