import { Html, RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box3, Shape, Vector3 } from "three";
import "./campusEvents.css";

const asset = (file) => `${import.meta.env.BASE_URL}events/${file}.webp`;
const notice = (id) => `https://www.scnu.ac.kr/museum/na/ntt/selectNttInfo.do?mi=2769&nttSn=${id}`;
const venues = [
  { id: "D4", node: "BLD_D4", events: [
    { title: "인공지능공학부 이매지니어 프로젝트 결과 전시회", place: "D4 실험실 1층", from: "2026-12-02", until: "2026-12-03", poster: asset("imagineer"), href: asset("imagineer") },
  ] },
  { id: "B1", node: "BLD_SCNU_B1", events: [
    { title: "묵향, 순천의 시간을 담다", place: "박물관 1층 로비", from: "2026-11-23", until: "2026-12-12", poster: asset("ink"), href: notice("281324804") },
    { title: "고흥 분청사기, 오늘을 빚다", place: "박물관 1층 디지털갤러리", from: "2026-11-09", until: "2026-12-04", poster: asset("ceramic"), href: notice("281324805") },
  ] },
];
const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const star = new Shape();
for (let i = 0; i < 10; i++) {
  const angle = Math.PI / 2 + i * Math.PI / 5;
  const radius = i % 2 ? 0.51 : 1;
  const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
  if (i === 0) star.moveTo(x, y);
  else star.lineTo(x, y);
}
star.closePath();
const geometryArgs = [star, { depth: 0.56, bevelEnabled: true, bevelSegments: 5, bevelThickness: 0.16, bevelSize: 0.13 }];
const STAR_RADIUS_PX = 13;
const LABEL_GAP_PX = 38;

function EventMarker({ venue, position, events, active, onFocus, onClose }) {
  const group = useRef(null);
  const mesh = useRef(null);
  const button = useRef(null);
  const reached = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const world = useMemo(() => new Vector3(), []);
  const floating = useRef(null);
  const board = useRef(null);
  const reveal = useRef(0);
  const visible = useRef(true);
  const invalidate = useThree(state => state.invalidate);
  const motion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  useEffect(() => {
    if (active) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && visible.current && !motion.matches) invalidate();
    }, 65);
    return () => window.clearInterval(timer);
  }, [active, invalidate, motion]);
  useFrame(({ camera, size, clock }, delta) => {
    if (!group.current || !mesh.current) return;
    group.current.getWorldPosition(world);
    const distance = camera.position.distanceTo(world);
    // Use view depth rather than radial distance: off-axis venues share the same pixel scale.
    world.applyMatrix4(camera.matrixWorldInverse);
    const unitsPerPixel = 2 * (camera.isPerspectiveCamera ? Math.max(0, -world.z) : 1)
      / (size.height * camera.projectionMatrix.elements[5]);
    const bobPx = active || motion.matches ? 0 : 1.5 * Math.sin(clock.elapsedTime * Math.PI / 2);
    floating.current.position.set(0, (LABEL_GAP_PX + bobPx) * unitsPerPixel, 0).applyQuaternion(camera.quaternion);
    mesh.current.quaternion.copy(camera.quaternion);
    mesh.current.rotateY(0.12);
    mesh.current.scale.setScalar(STAR_RADIUS_PX * unitsPerPixel);
    world.applyMatrix4(camera.projectionMatrix);
    visible.current = Math.abs(world.x) < 1.05 && Math.abs(world.y) < 1.05 && Math.abs(world.z) <= 1;
    const near = active && distance < 148;
    const goal = near ? 1 : 0;
    const step = Math.min(delta, 0.05) * 4;
    reveal.current = motion.matches ? goal : (near ? Math.min(1, reveal.current + step) : Math.max(0, reveal.current - step));
    board.current.visible = reveal.current > 0;
    board.current.scale.setScalar(Math.max(.001, reveal.current));
    if (reveal.current !== goal) invalidate();
    if (near !== expanded) setExpanded(near);
    if (active && reached.current && distance > 161) onClose();
    reached.current = active && (reached.current || near);
  });
  const close = () => { onClose(); button.current?.focus(); };
  return <group ref={group} position={position}>
    <group ref={floating}>
    <mesh ref={mesh}>
      <extrudeGeometry args={geometryArgs} /><meshStandardMaterial color="#ffd24a" roughness={0.48} metalness={0.12} />
    </mesh>
    <Html center zIndexRange={[13, 11]}>
      <div className="campus-event" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === "Escape" && active) { e.stopPropagation(); close(); } }}>
        <button type="button" className="campus-event-star" ref={button} aria-label={venue.id + " 행사 보기"} aria-expanded={active && expanded}
          onClick={() => active && expanded ? close() : onFocus(group.current.getWorldPosition(world).clone())} />
      </div>
    </Html>
    <group ref={board} position={[0, 3, 0]}>
      <RoundedBox args={[29.2, 22.8, 0.68]} radius={0.65} smoothness={3} position={[0, 11.4, 0]}>
        <meshStandardMaterial color="#dfdfd4" roughness={0.78} />
      </RoundedBox>
      <Html transform position={[0, 11.4, 0.36]} distanceFactor={40} zIndexRange={[15, 14]} pointerEvents="none">
        <section onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); close(); } }} className="campus-event-card" aria-label={venue.id + " 행사 안내"}
          aria-hidden={!(active && expanded)} inert={active && expanded ? undefined : ""}>
          <button type="button" className="campus-event-close" onClick={close} aria-label="행사 안내 닫기">×</button>
          <div className="campus-event-list">{events.map(event => <article key={event.href}>
            <h3>{event.title}</h3><p>{event.place}</p>
            <a href={event.href} target="_blank" rel="noopener noreferrer" aria-label={event.title + " 자세히 보기 (새 창)"}>
              <img src={event.poster} alt={event.title + " 포스터"} />
            </a>
          </article>)}</div>
        </section>
      </Html>
    </group>
    </group>
  </group>;
}

export function CampusEvents({ scene, anchors, date, flyToFocus }) {
  const [active, setActive] = useState(null);
  const positions = useMemo(() => {
    scene.updateWorldMatrix(true, true);
    return venues.map(venue => {
      const anchor = anchors.get("BLD_" + venue.id);
      if (anchor) return anchor.position;
      const node = scene.getObjectByName(venue.node);
      if (!node) return null;
      const bounds = new Box3().setFromObject(node).applyMatrix4(scene.matrixWorld.clone().invert());
      const point = bounds.getCenter(new Vector3());
      return [point.x, bounds.max.y + 6, point.z];
    });
  }, [scene, anchors]);
  const day = calendar.format(date ?? new Date());
  return venues.map((venue, i) => {
    const events = venue.events.filter(event => event.from <= day && day <= event.until);
    if (!positions[i] || !events.length) return null;
    return <EventMarker key={venue.id} venue={venue} position={positions[i]} events={events} active={active === venue.id}
      onFocus={point => { setActive(venue.id); flyToFocus(point); }} onClose={() => setActive(null)} />;
  });
}
