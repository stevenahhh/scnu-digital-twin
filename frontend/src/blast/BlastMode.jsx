import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Bomb, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import { Button, FOCUS_RING } from "../ui/Button.jsx";
import { cx } from "../ui/cx.mjs";
import { CAMPUS_CANVAS_GL } from "../lighting/CampusLighting";
import { PanelErrorBoundary } from "../components/PanelErrorBoundary";
import { BlastScene } from "./BlastScene";
import { createBlastAudio } from "./blastAudio.js";
import { DEFAULT_WEAPON_ID, WEAPONS, weaponById } from "./weapons.mjs";

const SKY = "#b7c9da";
const FLASH_COLOR = "#ffffff";
const CANVAS_GL = { ...CAMPUS_CANVAS_GL, stencil: true };
const meters = (value) => `${value.toLocaleString("ko-KR")} m`;
const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function Flash({ strength, seconds }) {
  const [lit, setLit] = useState(true);
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setLit(false));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{ backgroundColor: FLASH_COLOR, opacity: lit ? strength : 0, transition: lit ? "none" : `opacity ${seconds}s ease-out` }}
    />
  );
}

function Stat({ label, value }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{value}</dd>
    </>
  );
}

function WeaponDock({ selectedId, onSelect }) {
  return (
    <div role="radiogroup" aria-label="무기 선택" data-qa="blast-weapons"
      className="flex max-w-full gap-2 overflow-x-auto rounded-card bg-canvas p-2 shadow-popover">
      {WEAPONS.map((weapon) => {
        const selected = weapon.id === selectedId;
        return (
          <button
            key={weapon.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-keyshortcuts={weapon.hotkey}
            data-qa={`blast-weapon-${weapon.id}`}
            onClick={() => onSelect(weapon.id)}
            className={cx(
              "flex min-w-32 shrink-0 flex-col items-start gap-0.5 rounded-control border px-3 py-2 text-left text-caption",
              FOCUS_RING,
              selected ? "border-primary bg-primary/25" : "border-hairline hover:bg-surface-2",
            )}
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className="text-body font-semibold">{weapon.name}</span>
              <kbd className="text-ink-subtle">{weapon.hotkey}</kbd>
            </span>
            <span className="text-ink-muted">{weapon.detail}</span>
            <span className="tabular-nums">피해 반경 {meters(weapon.blastRadius)}</span>
            <span className="tabular-nums text-ink-muted">크레이터 {meters(weapon.craterRadius)}</span>
          </button>
        );
      })}
    </div>
  );
}

// 학교 폭파 시뮬레이션 모드(게임). 캠퍼스 모델 복제본 위에 무기를 투하하면 지면이 파이고 건물이 무너진다.
// 실제 캠퍼스나 대시보드 데이터에는 아무것도 쓰지 않는다.
export default function BlastMode({ onExit }) {
  const [weaponId, setWeaponId] = useState(DEFAULT_WEAPON_ID);
  const weapon = weaponById(weaponId);
  const weaponRef = useRef(weapon);
  weaponRef.current = weapon;
  const controlsRef = useRef(null);
  const [round, setRound] = useState(0);
  const [ready, setReady] = useState(false);
  const [stats, setStats] = useState(null);
  const [flash, setFlash] = useState(null);
  const [muted, setMuted] = useState(false);
  const audio = useMemo(() => createBlastAudio(), []);

  useEffect(() => () => audio.close(), [audio]);
  useEffect(() => audio.setMuted(muted), [audio, muted]);

  const reset = useCallback(() => setRound((value) => value + 1), []);
  const handleReady = useCallback(() => setReady(true), []);
  const handleFire = useCallback(() => audio.prime(), [audio]);
  const handleDetonate = useCallback((fired) => {
    audio.play(fired);
    if (fired.flash > 0 && !prefersReducedMotion()) {
      setFlash({ id: performance.now(), strength: fired.flash, seconds: fired.nuclear ? 2.5 : 0.8 });
    }
  }, [audio]);

  useEffect(() => {
    const handleKey = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const picked = WEAPONS.find((entry) => entry.hotkey === event.key);
      if (picked) setWeaponId(picked.id);
      else if (event.key === "Escape") onExit();
      else if (event.key === "r" || event.key === "R") reset();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onExit, reset]);

  return (
    <div data-qa="blast-mode" className="fixed inset-0 z-50 select-none bg-canvas text-ink">
      <PanelErrorBoundary
        label="폭파 시뮬레이션"
        message="3D 캠퍼스 모델을 불러오지 못했습니다"
        fallbackClassName="absolute inset-0 flex items-center justify-center"
      >
        <Canvas
          camera={{ position: [0, 380, 480], fov: 50, near: 1, far: 40000 }}
          gl={CANVAS_GL}
          dpr={[1, 1.75]}
          style={{ overflow: "clip" }}
        >
          <color attach="background" args={[SKY]} />
          <fog attach="fog" args={[SKY, 3000, 16000]} />
          <hemisphereLight args={["#e6eef7", "#5d4f40", 1.6]} />
          <directionalLight position={[300, 600, 250]} intensity={2.4} />
          <Suspense fallback={null}>
            <BlastScene
              key={round}
              weaponRef={weaponRef}
              controlsRef={controlsRef}
              onStats={setStats}
              onDetonate={handleDetonate}
              onReady={handleReady}
              onFire={handleFire}
            />
          </Suspense>
          <OrbitControls ref={controlsRef} makeDefault enableDamping dampingFactor={0.08}
            minDistance={20} maxDistance={9000} maxPolarAngle={Math.PI * 0.47} />
        </Canvas>
      </PanelErrorBoundary>
      {flash && <Flash key={flash.id} strength={flash.strength} seconds={flash.seconds} />}
      {!ready && (
        <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-body text-ink-muted">
          캠퍼스 모델을 불러오는 중입니다
        </p>
      )}
      <section aria-label="폭파 현황" className="pointer-events-none absolute left-4 top-4 w-72 rounded-card bg-canvas p-4 shadow-popover">
        <h1 className="flex items-center gap-2 text-body font-semibold">
          <Bomb aria-hidden="true" className="h-4 w-4" />
          캠퍼스 폭파 시뮬레이션
        </h1>
        <p className="mt-1 text-caption text-ink-muted">
          가상 게임 모드입니다. 피해 반경과 크레이터 크기는 게임 설정값이며 실제 무기 성능이나 캠퍼스 상태와 무관합니다.
        </p>
        {stats && (
          <dl data-qa="blast-stats" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-caption">
            <Stat label="투하" value={`${stats.blasts}회`} />
            <Stat label="무너진 건물" value={`${stats.destroyed} / ${stats.buildings}`} />
            <Stat label="반파된 건물" value={stats.damaged} />
            <Stat label="사라진 나무·가로등" value={stats.trees} />
          </dl>
        )}
      </section>
      <div className="absolute right-4 top-4 flex gap-2">
        <Button icon={<RotateCcw aria-hidden="true" className="h-4 w-4" />} aria-keyshortcuts="R" data-qa="blast-reset" onClick={reset}>
          복구
        </Button>
        <Button
          iconOnly
          label={muted ? "소리 켜기" : "소리 끄기"}
          aria-pressed={muted}
          icon={muted ? <VolumeX aria-hidden="true" className="h-4 w-4" /> : <Volume2 aria-hidden="true" className="h-4 w-4" />}
          onClick={() => setMuted((value) => !value)}
        />
        <Button variant="primary" icon={<X aria-hidden="true" className="h-4 w-4" />} aria-keyshortcuts="Escape" data-qa="blast-exit" onClick={onExit}>
          나가기
        </Button>
      </div>
      <div className="absolute inset-x-4 bottom-4 flex flex-col items-center gap-2">
        <p className="pointer-events-none rounded-control bg-canvas px-3 py-1 text-caption text-ink-muted">
          지도를 클릭하면 {weapon.name}을(를) 투하합니다. 드래그로 회전하고 휠로 확대합니다. 숫자 키 1~{WEAPONS.length}로 무기를 바꿉니다.
        </p>
        <WeaponDock selectedId={weaponId} onSelect={setWeaponId} />
      </div>
    </div>
  );
}
