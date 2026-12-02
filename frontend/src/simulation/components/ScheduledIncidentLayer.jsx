import { Html } from "@react-three/drei";
import { Vector3 } from "three";
import { useSimulationStore } from "../stores/simulationStore";
import { agentModelScale } from "../utils/agentInstances.mjs";
import { simulationHeadingToThree, simulationToThree } from "../utils/coordinateTransform";
import { VehicleEntity } from "./VehicleEntity";

export function ScheduledIncidentLayer({coordinateConfig, resolveHeight}) {
  const incident = useSimulationStore(state => state.scheduledIncident);
  if (!incident) return null;
  const contact = incident.phase === "contact";
  return <group name="교통 시뮬레이션 모의 차량 사고">
    {incident.vehicles.map((car, index) => {
      const position = simulationToThree(car, coordinateConfig);
      const height = resolveHeight?.(position, car);
      return <group key={car.id} name={car.id}
        position={[position.x, Number.isFinite(height) ? height : position.y, position.z]}
        rotation-y={simulationHeadingToThree(car.heading, coordinateConfig)}
        scale={agentModelScale(new Vector3(), car, coordinateConfig?.scale)}>
        <VehicleEntity riskLevel={contact ? "danger" : "normal"} opacity={incident.opacity}/>
        {contact && index === 0 && <Html center position={[0, 2.5, 0]} zIndexRange={[4, 0]} style={{pointerEvents:"none"}}>
          <span className="whitespace-nowrap rounded-control border border-hairline bg-surface-1 px-2 py-1 text-caption font-semibold text-danger">모의 접촉 사고</span>
        </Html>}
      </group>;
    })}
  </group>;
}
