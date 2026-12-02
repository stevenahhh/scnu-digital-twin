import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { simulationHeadingToThree, simulationToThree } from "../utils/coordinateTransform";
import { agentModelScale } from "../utils/agentInstances.mjs";
import { ContactShadow } from "./ContactShadow";
import { PedestrianEntity } from "./PedestrianEntity";
import { ScooterEntity } from "./ScooterEntity";
import { VehicleEntity } from "./VehicleEntity";
import { RISK_COLORS } from "../utils/riskColors.mjs";

export const TrafficEntity = React.memo(function TrafficEntity({ entity, coordinateConfig, renderEntity, resolveHeight, selected, onSelect, contactShadow = false }) {
  const group = useRef();
  const initial = useMemo(() => {
    const position = simulationToThree(entity, coordinateConfig);
    const resolvedY = resolveHeight?.(position, entity);
    if (Number.isFinite(resolvedY)) position.y = resolvedY;
    return position;
  }, [entity.id, coordinateConfig, resolveHeight]);
  const scale = agentModelScale(new THREE.Vector3(), entity, coordinateConfig?.scale);

  useFrame(() => {
    if (!group.current) return;
    const target = simulationToThree(entity, coordinateConfig);
    const resolvedY = resolveHeight?.(target, entity);
    if (Number.isFinite(resolvedY)) target.y = resolvedY;
    if (![target.x, target.y, target.z].every(Number.isFinite)) return;
    group.current.position.copy(target);
    group.current.rotation.y = simulationHeadingToThree(entity.heading, coordinateConfig);
  });

  return (
    <group
      ref={group}
      position={[initial.x, initial.y, initial.z]}
      onClick={(event) => { event.stopPropagation(); onSelect?.(entity.id); }}
      onPointerOver={(event) => { event.stopPropagation(); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { document.body.style.cursor = "default"; }}
      userData={{ simulationAgentId: entity.id }}
    >
      <mesh position={[0, 1, 0]}>
        <sphereGeometry args={[2.1, 8, 8]} />
        <meshBasicMaterial transparent opacity={0.001} depthWrite={false} />
      </mesh>
      {contactShadow && <group scale={[scale.x, 1, scale.z]}><ContactShadow type={entity.type} /></group>}
      {renderEntity ? renderEntity(entity) : (
        <group scale={scale}>
          {entity.type === "car" && <VehicleEntity riskLevel={entity.risk_level} emergency={String(entity.state).toLowerCase() === "emergency"} />}
          {entity.type === "person" && <PedestrianEntity speed={entity.speed} riskLevel={entity.risk_level} />}
          {entity.type === "scooter" && <ScooterEntity riskLevel={entity.risk_level} state={entity.state} />}
        </group>
      )}
      {entity.risk_level !== "normal" && (
        <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.1, 1.35, 24]} />
          <meshBasicMaterial
            color={RISK_COLORS[entity.risk_level] ?? "#eab308"}
            transparent
            opacity={0.75}
            depthWrite={false}
          />
        </mesh>
      )}
      {selected && (
        <mesh position={[0, 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.45, 1.62, 32]} />
          <meshBasicMaterial color="#06b6d4" transparent opacity={0.95} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
});
