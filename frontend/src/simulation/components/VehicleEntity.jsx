import React from "react";
import { EMERGENCY_HEX } from "../../ui/sceneTokens.mjs";
import { RISK_COLORS } from "../utils/riskColors.mjs";

export const VehicleEntity = React.memo(function VehicleEntity({ riskLevel = "normal", emergency = false, opacity = 1 }) {
  const color = emergency ? EMERGENCY_HEX : RISK_COLORS[riskLevel] ?? "#25636b";
  const fade = {opacity, transparent: opacity < 1, depthWrite: opacity >= 1};
  return (
    <group>
      <mesh position={[0, 0.48, 0]}>
        <boxGeometry args={[1.35, 0.75, 2.6]} />
        <meshStandardMaterial color={color} roughness={0.55} {...fade}/>
      </mesh>
      <mesh position={[0, 0.95, -0.15]}>
        <boxGeometry args={[1.12, 0.45, 1.2]} />
        <meshStandardMaterial color={emergency ? "#dbeafe" : "#d7e4e5"} roughness={0.35} {...fade}/>
      </mesh>
      {[[-0.72, 0.25, -0.75], [0.72, 0.25, -0.75], [-0.72, 0.25, 0.78], [0.72, 0.25, 0.78]].map((position, index) => (
        <mesh key={index} position={position} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.25, 0.25, 0.16, 12]} />
          <meshStandardMaterial color="#172029" {...fade}/>
        </mesh>
      ))}
      {emergency && (
        <mesh position={[0, 1.22, 0]}>
          <boxGeometry args={[0.65, 0.12, 0.18]} />
          <meshBasicMaterial color="#ef4444" {...fade}/>
        </mesh>
      )}
    </group>
  );
});
