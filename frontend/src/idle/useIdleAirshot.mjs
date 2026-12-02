import { useCallback, useEffect, useRef, useState } from "react";
import { addAfterEffect } from "@react-three/fiber";
import { prefersReducedMotion } from "../camera/useFlyTo.mjs";
import { scriptedCamera } from "../camera/scriptedCamera.mjs";
import { entranceQueue } from "../guestbook/entranceQueue.mjs";
import { useRemoteCommand } from "../live/remoteCommands.mjs";
import { AIRSHOT_FADE_MS, IDLE_ACTIVITY_EVENTS, IDLE_TIMEOUT_MS, airshotView, createIdleTimer } from "./airshot.mjs";

// 대기 화면이 시작될 때 OrbitControls에 보내는 start. 진행 중인 시점 비행·투어를 끊는다. 이 표식이 없는 start(사람의 조작,
// 원격 카메라 명령의 비행)는 반대로 대기 화면을 끝내고 카메라를 그쪽에 넘긴다.
export const AIRSHOT_START_EVENT = Object.freeze({ type: "start", airshot: true });
const MAX_FRAME_STEP_MS = 100;
const CAPTURE_WAIT_MS = 250;

const viewOf = (controls) => ({ position: controls.object.position.toArray(), target: controls.target.toArray() });

// 지금 화면에 그려진 프레임 한 장을 overlay(2D 캔버스)에 복사한다. 드로잉 버퍼는 그 프레임 안에서만 읽을 수 있으므로
// 렌더(후처리 포함) 직후에 도는 addAfterEffect에서 복사한다. 프레임이 오지 않으면(숨은 탭 등) 복사 없이 끝낸다.
function captureFrame(state, overlay) {
  const source = state?.gl?.domElement;
  const context = source && overlay?.getContext("2d");
  if (!context) return Promise.resolve(false);
  return new Promise((resolve) => {
    let unsubscribe = null;
    let timer = null;
    const finish = (captured) => {
      unsubscribe?.();
      clearTimeout(timer);
      resolve(captured);
    };
    unsubscribe = addAfterEffect(() => {
      overlay.width = source.width;
      overlay.height = source.height;
      context.drawImage(source, 0, 0);
      finish(true);
    });
    timer = setTimeout(() => finish(false), CAPTURE_WAIT_MS);
    state.invalidate();
  });
}

// 메인·학생 화면의 대기 화면. 입력 없이 timeoutMs가 지나거나 원격 명령 screen.idle이 오면 들어가고,
// 지도 클릭(AirshotLayer)·키 입력·다른 카메라 조작이 끝낸다. 들어가고 나올 때 화면은 AIRSHOT_FADE_MS 동안 크로스페이드한다.
// camera는 useCampusCamera의 값(stopTour), onEnter는 들어가기 직전에 화면을 캠퍼스 전체로 돌려놓는 곳이다(D4 상세 닫기 등).
export function useIdleAirshot({ controlsRef, canvasStateRef, camera, onEnter, timeoutMs = IDLE_TIMEOUT_MS }) {
  const [active, setActive] = useState(false);
  const overlayRef = useRef(null);
  const runRef = useRef(null);
  const fadeRef = useRef(null);
  const latest = useRef({ camera, onEnter });
  latest.current = { camera, onEnter };

  const apply = useCallback((controls, view, flying) => {
    controls.object.userData.campusFlying = flying;
    controls.object.position.set(...view.position);
    controls.target.set(...view.target);
    controls.update();
    canvasStateRef.current?.invalidate?.();
  }, [canvasStateRef]);

  // 지금 프레임을 덮개로 떠 두고 switchView로 카메라를 바꾼 뒤 덮개를 걷는다. 동작 줄이기 설정이면 바로 바꾼다.
  const crossfade = useCallback(async (switchView) => {
    const overlay = overlayRef.current;
    fadeRef.current?.cancel();
    const captured = !prefersReducedMotion() && await captureFrame(canvasStateRef.current, overlay);
    switchView();
    if (!captured) return;
    overlay.hidden = false;
    const fade = overlay.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: AIRSHOT_FADE_MS, easing: "linear", fill: "forwards" });
    const hide = () => {
      if (fadeRef.current !== fade) return;
      fadeRef.current = null;
      overlay.hidden = true;
      fade?.cancel();
    };
    fadeRef.current = fade ?? null;
    if (fade) fade.finished.then(hide, hide);
    else overlay.hidden = true;
  }, [canvasStateRef]);

  const exit = useCallback(({ restore = true } = {}) => {
    const run = runRef.current;
    if (!run) return;
    runRef.current = null;
    cancelAnimationFrame(run.frame);
    run.dispose();
    setActive(false);
    const controls = controlsRef.current;
    if (!controls?.object) return;
    controls.object.userData.campusFlying = false;
    if (restore) void crossfade(() => { if (!runRef.current) apply(controls, run.saved, false); });
  }, [apply, controlsRef, crossfade]);

  const enter = useCallback(() => {
    if (runRef.current) return true;
    const controls = controlsRef.current;
    if (!controls?.object) return false;
    latest.current.onEnter?.();
    latest.current.camera?.stopTour?.();
    const run = { saved: viewOf(controls), elapsed: 0, last: null, frame: null };
    runRef.current = run;
    controls.dispatchEvent({ ...AIRSHOT_START_EVENT });
    controls.dispatchEvent({ type: "end" });
    const endScripted = scriptedCamera.begin();
    const takeOver = (event) => { if (!event?.airshot) exit({ restore: false }); };
    controls.addEventListener("start", takeOver);
    run.dispose = () => {
      endScripted();
      controls.removeEventListener("start", takeOver);
    };
    // 방명록 입장이 카메라를 쓰는 동안은 궤도를 멈췄다가, 입장이 카메라를 되돌려 놓으면 그 자리에서 이어 돈다.
    const tick = () => {
      if (runRef.current !== run) return;
      const now = performance.now();
      const step = run.last === null ? 0 : Math.min(now - run.last, MAX_FRAME_STEP_MS);
      run.last = now;
      if (!entranceQueue.current()) {
        run.elapsed += step;
        apply(controls, airshotView(run.elapsed), true);
      }
      run.frame = requestAnimationFrame(tick);
    };
    setActive(true);
    void crossfade(() => {
      if (runRef.current !== run) return;
      apply(controls, airshotView(0), true);
      run.frame = requestAnimationFrame(tick);
    });
    return true;
  }, [apply, controlsRef, crossfade, exit]);

  // 대기 타이머: 대기 화면이 아닐 때 입력이 멈춘 시간을 잰다. 장면이 아직 없어 못 들어가면 다시 잰다.
  useEffect(() => {
    if (active || timeoutMs === null) return undefined;
    const timer = createIdleTimer({ timeoutMs, onIdle: () => { if (!enter()) timer.poke(); } });
    const poke = () => timer.poke();
    for (const type of IDLE_ACTIVITY_EVENTS) window.addEventListener(type, poke, { capture: true, passive: true });
    timer.poke();
    return () => {
      timer.stop();
      for (const type of IDLE_ACTIVITY_EVENTS) window.removeEventListener(type, poke, { capture: true });
    };
  }, [active, enter, timeoutMs]);

  // 대기 화면 중 키 입력은 대기 화면을 끝낸다(지도 클릭은 AirshotLayer가 받는다).
  useEffect(() => {
    if (!active) return undefined;
    const leave = () => exit();
    window.addEventListener("keydown", leave, { capture: true });
    return () => window.removeEventListener("keydown", leave, { capture: true });
  }, [active, exit]);

  useEffect(() => () => exit({ restore: false }), [exit]);

  useRemoteCommand("screen.idle", () => {
    if (!enter()) throw new Error("campus camera is not ready");
  });

  return { active, enter, exit, overlayRef };
}
