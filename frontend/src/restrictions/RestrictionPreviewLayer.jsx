import { useEffect, useMemo, useRef } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { RISK_WARNING_HEX } from "../ui/sceneTokens.mjs";
import { simulationToThree } from "../simulation/utils/coordinateTransform";
import { restrictionRibbon, roadLabelPoint } from "./restrictionModel.mjs";
import { useRestrictionPreview } from "./useRestrictionPreview.mjs";

const LIFT = 0.4;
const MARKER_LIFT = 5;
const HALF_WIDTH_M = 4;

// 챗봇이 확인을 기다리는 도로 통제 제안을 지도에서 천천히 깜빡이는(투명도가 오르내리는) 띠와 "통제 예정" 이름표로 보인다.
export function RestrictionPreviewLayer({ coordinateConfig, resolveHeight, labelsHidden }) {
  const { roads } = useRestrictionPreview();
  const material = useRef(null);
  const drawing = useMemo(() => {
    if (roads.length === 0) return null;
    const toWorld = ([x, z]) => {
      const world = simulationToThree({ x, y: 0, z }, coordinateConfig);
      return [world.x, resolveHeight(world) + LIFT, world.z];
    };
    const ribbon = restrictionRibbon(roads.flatMap((road) => road.segments), toWorld, { halfWidth: HALF_WIDTH_M, stripe: Number.POSITIVE_INFINITY });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(ribbon.positions, 3));
    geometry.setIndex(ribbon.indices);
    const labels = roads.flatMap((road) => {
      const point = roadLabelPoint(road.segments);
      if (!point) return [];
      const [x, y, z] = toWorld(point);
      return [{ id: road.targetId, name: road.name, position: [x, y + MARKER_LIFT, z] }];
    });
    return { geometry, labels };
  }, [roads, coordinateConfig, resolveHeight]);

  useEffect(() => () => drawing?.geometry.dispose(), [drawing]);
  useFrame((state) => {
    if (!drawing || !material.current) return;
    material.current.opacity = 0.2 + 0.65 * (0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 4));
    state.invalidate();
  });

  if (!drawing) return null;
  return (
    <group name="restriction-preview">
      <mesh geometry={drawing.geometry} renderOrder={4} raycast={() => null}>
        <meshBasicMaterial ref={material} color={RISK_WARNING_HEX} transparent opacity={0.6} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-8} />
      </mesh>
      {!labelsHidden && drawing.labels.map((label) => (
        <Html key={label.id} center position={label.position} zIndexRange={[6, 2]} style={{ pointerEvents: "none" }}>
          <span data-qa="restriction-preview-marker" data-target={label.id} className="flex items-center gap-1 whitespace-nowrap rounded-control border border-warning bg-surface-1 px-2 py-1 text-caption font-semibold text-ink shadow-popover">
            <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-warning motion-safe:animate-pulse" />
            {`통제 예정 · ${label.name}`}
          </span>
        </Html>
      ))}
    </group>
  );
}
