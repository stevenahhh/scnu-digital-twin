import { Canvas, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Box, Scan, Sun } from "lucide-react";
import { formatRoomNumber } from "../utils/d4BuildingData.mjs";
import { D4_SCENE as C, SELECTION_HEX } from "../ui/sceneTokens.mjs";
import { Block, D4FloorShell } from "./D4FloorShell";
import { d4FloorPlan } from "./d4FloorPlan.mjs";
import { D4FloorFurniture } from "./D4FloorFurniture";
import { D4Lectures } from "./D4Lectures";
import { isChristmas } from "../events/christmasDate.mjs";
import { isImagineerFloor } from "../events/imagineerExhibition.mjs";

const GraduationShow = lazy(() => import("./D4GraduationShow").then(module => ({ default: module.D4GraduationShow })));

function FloorOrbit({ preset }) {
  const { camera, size, invalidate } = useThree();
  const orbit = useRef(null);
  const fitZoom = Math.min(size.width / 18.8, size.height / 11.4);
  useLayoutEffect(() => {
    const controls = orbit.current;
    if (!controls) return;
    controls.target.set(0, .12, 0);
    if (preset.view === "plan") camera.position.set(0, 24, .03);
    else camera.position.set(6.4, 13.5, 17);
    camera.zoom = fitZoom;
    camera.updateProjectionMatrix();
    controls.update();
    invalidate();
  }, [camera, fitZoom, invalidate, preset]);
  return <OrbitControls ref={orbit} enablePan={false} enableDamping={false}
    minZoom={fitZoom * .65} maxZoom={fitZoom * 3.2} maxPolarAngle={Math.PI * .41} />;
}

// Low section walls expose each room floor, window sill and entrance from above.
function RoomCell({ cell, selected, inUse, onSelect }) {
  const { room, x, z, width } = cell;
  const outer = Math.sign(z);
  const selectable = room.isSelectable !== false;
  const fill = selectable ? C.roomIdle : C.roomUtility;
  const select = event => { event.stopPropagation(); if (!(event.delta > 4)) onSelect(room.id); };
  const door = Math.min(.46, width * .30);
  return (
    <group position={[x, 0, z]} onClick={selectable ? select : undefined}>
      <Block at={[0, .055, 0]} size={[width - .025, .11, 1.90]} color={selected ? SELECTION_HEX : fill} />
      <Block at={[0, .15, outer * .92]} size={[width, .30, .10]} color={C.wall} />
      <Block at={[0, .92, outer * .92]} size={[width, .10, .10]} color={C.wall} />
      <mesh position={[0, .58, outer * .92]}>
        <boxGeometry args={[width - .07, .57, .045]} />
        <meshStandardMaterial color={C.glazing} transparent opacity={.36} depthWrite={false} roughness={.25} />
      </mesh>
      {[-.48, 0, .48].map(offset =>
        <Block key={offset} at={[width * offset, .59, outer * .92]} size={[.055, .62, .09]} color={C.rail} />
      )}
      {[-1, 1].map(side =>
        <Block key={side} at={[side * (width / 2 - .025), .35, 0]} size={[.05, .70, 1.86]} color={C.wall} />
      )}
      <Block at={[-door / 2, .14, -outer * .92]} size={[width - door, .28, .065]} color={C.wall} />
      <Html center position={[0, .27, -outer * .78]} zIndexRange={[4, 1]}>
        {selectable ? (
          <button type="button" data-qa="d4-room-label" aria-label={room.roomNumber + " 강의실 상세"}
            aria-pressed={selected} aria-description={room.specialLabel + (inUse ? " · 사용 중" : "")}
            title={room.specialLabel + (inUse ? " · 사용 중" : "")}
            onClick={select}
            className="relative rounded-control bg-surface-1 px-0.5 py-0.5 text-micro font-semibold leading-none text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary aria-pressed:text-on-primary sm:px-1">
            {formatRoomNumber(room.roomNumber)}
            {inUse && <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-pill border border-surface-1 bg-success"><span className="sr-only">사용 중</span></span>}
          </button>
        ) : <span className="pointer-events-none whitespace-nowrap rounded-control bg-surface-1 px-0.5 text-micro text-ink">{room.roomNumber}</span>}
      </Html>
    </group>
  );
}

export function D4RoomGridScene({ wingId, floor, sceneDate, rooms, roomUsageById, selectedRoomId, onSelectRoom }) {
  const plan = useMemo(() => d4FloorPlan(wingId, floor, rooms), [wingId, floor, rooms]);
  const exhibition = isImagineerFloor(wingId, floor, sceneDate);
  const [preset, setPreset] = useState({ view: "cutaway" });
  const lift = <ArrowUpDown aria-hidden="true" size={12} />;
  const terrace = <Sun aria-hidden="true" size={12} />;
  const mark = "pointer-events-none flex items-center justify-center rounded-control bg-surface-1 p-0.5 text-ink";
  return (
    <figure className="m-0 w-full" aria-label={(wingId === "right" ? "교수동 " : "실험동 ") + (floor === 0 ? "지하 1" : floor) + "층 배치도"}>
      <div className="relative aspect-[17/11] max-h-[min(48vh,430px)] w-full cursor-grab overflow-hidden rounded-card border border-hairline bg-surface-2 active:cursor-grabbing">
        <Canvas orthographic shadows camera={{ position: [6.4, 13.5, 17], near: .1, far: 100 }} frameloop="demand" gl={{ alpha: true }}>
          <FloorOrbit preset={preset} />
          <hemisphereLight args={["#fff8eb", "#79838b", 1.45]} />
          <directionalLight position={[-6, 15, -4]} intensity={2.1} castShadow
            shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-11} shadow-camera-right={11}
            shadow-camera-top={10} shadow-camera-bottom={-10} shadow-normalBias={.015} />
          <D4FloorShell plan={plan} />
          <D4FloorFurniture cells={plan.cells} />
          {wingId === "right" && <D4Lectures cells={plan.cells} santa={isChristmas(sceneDate)} />}
          {exhibition && <Suspense fallback={null}><GraduationShow /></Suspense>}
          {plan.cells.map(cell => <RoomCell key={cell.room.id} cell={cell} selected={cell.room.id === selectedRoomId}
            inUse={roomUsageById?.get(cell.room.id)} onSelect={onSelectRoom} />)}
          {!exhibition && <Html center position={[0, .1, 0]} style={{ pointerEvents: "none" }} zIndexRange={[1, 0]}>
            <span className="whitespace-nowrap rounded-control bg-surface-2 px-2 py-1 text-caption text-ink-muted">
              {plan.upper ? "중앙 개방부" : "중앙 바닥"}
            </span>
          </Html>}
          <Html center position={[plan.liftX, 1.34, 0]} style={{ pointerEvents: "none" }} zIndexRange={[2, 0]}>
            <span className={mark} aria-label="엘리베이터">{lift}</span>
          </Html>
          {plan.terraceWidth > 0 && (
            <Html center position={[plan.terraceX, .15, 0]} style={{ pointerEvents: "none" }} zIndexRange={[2, 0]}>
              <span className={mark} aria-label="야외 테라스">{terrace}</span>
            </Html>
          )}
        </Canvas>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-muted">
        <span>드래그로 회전 · 스크롤 또는 핀치로 확대</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="기본 입체 시점" onClick={() => setPreset({ view: "cutaway" })}
            className="inline-flex min-h-8 items-center gap-1 rounded-control border border-hairline px-2 text-ink"><Box size={13} />입체</button>
          <button type="button" aria-label="위에서 보기" onClick={() => setPreset({ view: "plan" })}
            className="inline-flex min-h-8 items-center gap-1 rounded-control border border-hairline px-2 text-ink"><Scan size={13} />평면</button>
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-muted">
        {exhibition && <>
          <span className="w-full font-semibold text-ink">이매지니어 프로젝트 결과 전시회</span>
          <span className="sr-only">캠퍼스 온도와 태양광 작품 포스터, 디지털 트윈 시연 모니터가 있습니다. 맞은편에는 네 팀의 발표 부스가 있습니다.</span>
        </>}
        <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: C.roomIdle }} />강의·연구실</span>
        {plan.terraceWidth > 0 && <span className="inline-flex items-center gap-1">{terrace}야외 테라스</span>}
        <span className="inline-flex items-center gap-1">{lift}엘리베이터</span>
        {rooms.some(room => roomUsageById?.get(room.id)) && <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-pill bg-success" />사용 중</span>}
      </figcaption>
    </figure>
  );
}
