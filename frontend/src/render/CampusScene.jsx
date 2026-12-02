import { Suspense, lazy, memo, useEffect } from "react";
import { OrbitControls, useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { flightFrames } from "../camera/flightFrames.mjs";
import { CityModel } from "../CityModel";
import { OrbitGestures } from "../camera/OrbitGestures";
import { ORBIT_DAMPING_FACTOR, ORBIT_LIMITS, TILT_LIMITS } from "../camera/cameraCommands.mjs";
import { polarLimits } from "../camera/topDownMode.mjs";
import { usePolarLimitSpring } from "../camera/usePolarLimitSpring.mjs";
import { useTopDownMode } from "../camera/useTopDownMode";
import { CAMPUS_MODEL_URL } from "../campusModelAsset.mjs";
import { CampusLighting } from "../lighting/CampusLighting";
import { HorizonSkirt } from "../lighting/HorizonSkirt";
import { ShadowBaker } from "../lighting/ShadowBaker";
import { SUN_DISC_HEX } from "../lighting/sceneBackground.mjs";
import { SceneWeatherBinding } from "../weather/SceneWeatherBinding";
import { PrecipitationLayer } from "../weather/PrecipitationLayer";
import { CampusTrafficSimulation } from "../simulation";
import { campusLoad } from "../loading/campusLoad.mjs";
import { MedSiteScene } from "../medSite/MedSiteScene";
import { useMedSiteActive } from "../medSite/medSiteView.mjs";
import { useLiveEvents } from "../live/liveEvents.mjs";
import { entranceQueue } from "../guestbook/entranceQueue.mjs";

// 조작 대시보드의 명령 통로는 장면이 의대 부지로 바뀌어도 끊지 않는다(연결 확인의 열린 화면 수에서 빠지지 않게).
const queueEntrance = (visit) => entranceQueue.push(visit);

// 모델 응답이 멈췄을 때 다시 시도: 캐시된 요청을 지우면, attempt로 다시 마운트된 Suspense가 GLB를 새로 받는다(페이지는 새로 읽지 않는다).
export function clearCampusModel() {
  useGLTF.clear(CAMPUS_MODEL_URL);
  campusLoad.restart();
}

// 보통/높음 품질의 후처리 청크. 낮음에서는 마운트하지 않으므로 내려받지도 않는다.
const HighTierEffects = lazy(() => import("../postfx/HighTierEffects"));

// Canvas 안쪽 Suspense의 fallback으로 마운트되어 있는 동안만 DOM 쪽 로딩 표시를 켠다.
// R3F 트리 안에서는 DOM 요소를 그릴 수 없으므로 상태만 바깥으로 올린다.
function SceneLoadingSignal({ onChange }) {
  useEffect(() => {
    onChange(true);
    return () => onChange(false);
  }, [onChange]);
  return null;
}

// 모델과 함께 마운트된다. 첫 장면이 그려질 두 프레임 뒤에 로딩 화면에 알린다.
function SceneReadySignal() {
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(campusLoad.markSceneReady);
    });
    return () => {
      cancelAnimationFrame(frame);
      campusLoad.markSceneGone();
    };
  }, []);
  return null;
}

// 3D 캠퍼스 장면(R3F Canvas의 자식). 값이 실제로 바뀔 때만 다시 그리도록 memo로 감싼다: 장면 트리가 다시 그려지면
// 인라인 이벤트 핸들러가 바뀐 것으로 보고 R3F가 invalidate해서 demand 루프가 한 장을 더 그린다.
export const CampusScene = memo(function CampusScene({
  background, sunVector, sunVisible, sunAltitude, sceneMinute, sceneDate, weatherScene, quality, shadowMapSizes,
  controlsRef, selectedId, labelsHidden, occluderRef, chromeRefs,
  activePresetId, selectedElementId, selectionOutline, onLabelRegistry, onDragStart, headlineById,
  onSelect, onBuildingClick, onBuildingProximity, onD4Enter, onOrbitStart, onOrbitEnd, onLoadingChange, attempt = 0, presentation = false,
  onCompare, restrictions, labelRegistry, onCatGroupChange,
}) {
  // 의대 예정 부지를 띄우는 동안에는 캠퍼스 모형과 교통 시뮬레이션을 내린다. 숨기기만 하면 보이지 않는 건물이 클릭을 받고
  // CityModel의 카메라 충돌 보정이 캠퍼스 지형을 기준으로 계속 실행된다.
  const medSite = useMedSiteActive();
  useLiveEvents(queueEntrance);
  // 도로 통제 모드면 수직으로만 내려다본다(자유 카메라 키를 누르는 동안과 그 시점으로 날아가는 동안은 푼다)
  const polar = polarLimits(useTopDownMode(), TILT_LIMITS);
  usePolarLimitSpring(controlsRef, polar);
  const invalidate = useThree(state => state.invalidate);
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    let pending = null;
    const frames = {
      request(callback) { pending = callback; invalidate(); return callback; },
      cancel(callback) { if (pending === callback) pending = null; },
      advance() { const callback = pending; pending = null; callback?.(); },
    };
    flightFrames.set(controls, frames);
    return () => flightFrames.delete(controls);
  }, [controlsRef, invalidate]);
  // Advance just before OrbitControls and all camera-dependent scene passes.
  useFrame(() => flightFrames.get(controlsRef.current)?.advance(), -2);
  return (
    <>
      <color attach="background" args={[background]} />
      <CampusLighting
        sunVector={sunVector}
        sunVisible={sunVisible}
        sunAltitude={sunAltitude}
        sceneMinute={sceneMinute}
        shadowMapSizes={shadowMapSizes}
        controlsRef={controlsRef}
        overcast={weatherScene.overcast ?? 0}
      />
      <HorizonSkirt />
      <SceneWeatherBinding
        sunIntensityScale={weatherScene.sunIntensityScale}
        fogDensityScale={weatherScene.fogDensityScale}
        turbidityDelta={weatherScene.turbidityDelta}
        ambientScale={weatherScene.ambientScale}
      />
      <PrecipitationLayer
        kind={weatherScene.precipitationKind ?? null}
        intensity={weatherScene.precipitationIntensity ?? 0}
        quality={quality}
        controlsRef={controlsRef}
      />
      {sunVisible && (
        <mesh position={sunVector.map((v) => v * 100)}>
          <sphereGeometry args={[10, 32, 32]} />
          <meshBasicMaterial color={SUN_DISC_HEX} />
        </mesh>
      )}
      <Suspense key={attempt} fallback={<SceneLoadingSignal onChange={onLoadingChange} />}>
        {medSite ? (
          <Suspense fallback={null}>
            <MedSiteScene controlsRef={controlsRef} />
          </Suspense>
        ) : (
          <>
        <CityModel
          position={[0, 0, 0]}
          controlsRef={controlsRef}
          isNight={!sunVisible}
          date={sceneDate}
          selectedId={selectedId}
          onSelect={onSelect}
          onCompare={onCompare}
          onBuildingClick={onBuildingClick}
          onBuildingProximity={onBuildingProximity}
          onD4Enter={onD4Enter}
          labelsHidden={labelsHidden}
          occluderRef={occluderRef}
          chromeRefs={chromeRefs}
          activePresetId={activePresetId}
          onCatGroupChange={onCatGroupChange}
          selectedElementId={selectedElementId}
          selectionOutline={selectionOutline}
          onLabelRegistry={onLabelRegistry}
          onDragStart={onDragStart}
          headlineById={headlineById}
          presentation={presentation}
          quality={quality}
        />
        <CampusTrafficSimulation contactShadows={quality === "high"} restrictions={restrictions} labelRegistry={labelRegistry} labelsHidden={labelsHidden} controlsRef={controlsRef} />
          </>
        )}
        <ShadowBaker sunKey={sunVector.join(",")} />
        <SceneReadySignal />
      </Suspense>
      <OrbitControls
        ref={controlsRef}
        onStart={onOrbitStart}
        onEnd={onOrbitEnd}
        enableDamping
        dampingFactor={ORBIT_DAMPING_FACTOR}
        enableZoom
        zoomSpeed={1}
        minDistance={ORBIT_LIMITS.minDistance}
        maxDistance={ORBIT_LIMITS.maxDistance}
        target={[0, 0, 0]}
      />
      <OrbitGestures controlsRef={controlsRef} />
      {quality !== "low" && (
        <Suspense fallback={null}>
          <HighTierEffects tier={quality} sunAltitude={sunAltitude} selectedElementId={selectedElementId} />
        </Suspense>
      )}
    </>
  );
});
