import { useEffect, useMemo } from "react";
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { ACCENT_HEX } from "../ui/sceneTokens.mjs";
import { threeToSimulation, simulationToThree } from "../simulation/utils/coordinateTransform";
import { SimulationHttpError, describeSimulationError, getJson } from "../simulation/api/simulationHttp.mjs";
import { parseRoute, routeChevrons, routeQuery } from "./campusRoute.mjs";
import { polylineStrip, smoothPolyline } from "../utils/polyline.mjs";
import { campusRouteStore, useCampusRoute } from "./campusRouteStore";

// 경로 띠와 방향 화살표의 크기(m). 장면 단위로는 coordinateConfig.scale을 곱한다.
const RIBBON_HALF_WIDTH_M = 2.5;
// 이 거리(m) 안의 교통망 선 흔들림은 지운다.
const SMOOTH_TOLERANCE_M = 1.5;
const CHEVRON_SPACING_M = 16;
const CHEVRON_SIZE_M = 2.6;
const RIBBON_LIFT = 0.35;
const CHEVRON_LIFT = 0.45;
const MARKER_LIFT = 4;
const COLOR = new THREE.Color(ACCENT_HEX);
const WHITE = new THREE.Color("#ffffff");

function chevronGeometry(size) {
  const shape = new THREE.Shape();
  shape.moveTo(0, size);
  shape.lineTo(size * 0.8, -size * 0.4);
  shape.lineTo(0, 0);
  shape.lineTo(-size * 0.8, -size * 0.4);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

function EndpointMarker({ position, role, name, hidden }) {
  if (hidden) return null;
  return (
    <Html center position={position} zIndexRange={[6, 2]} style={{ pointerEvents: "none" }}>
      <span data-qa={`route-marker-${role}`} className="flex items-center gap-1 whitespace-nowrap rounded-control border border-primary bg-surface-1 px-2 py-1 text-caption font-semibold text-ink shadow-popover">
        <span aria-hidden="true" className={`h-2 w-2 rounded-pill ${role === "from" ? "bg-surface-1 ring-2 ring-primary" : "bg-primary"}`} />
        {`${role === "from" ? "출발" : "도착"} · ${name}`}
      </span>
    </Html>
  );
}

// 3D 장면 위 길찾기: 출발·도착이 정해지면 시뮬레이션 서버에 보행 경로를 묻고, 땅 위에 띠와 진행 방향 화살표를 그린다.
// 건물 자리는 레지스트리(라벨 앵커) 좌표에서 modelCenter를 뺀 장면 좌표이고, 이를 시뮬레이션 좌표로 바꿔 요청한다.
export function CampusRouteLayer({ coordinateConfig, resolveHeight, modelCenter, labelsHidden }) {
  const invalidate = useThree((state) => state.invalidate);
  const { from, to, requestKey, route } = useCampusRoute();
  const scale = coordinateConfig.scale || 1;

  useEffect(() => {
    if (!requestKey || !modelCenter) return undefined;
    const toSim = (endpoint) => {
      const point = threeToSimulation({ x: endpoint.position[0] - modelCenter.x, y: 0, z: endpoint.position[2] - modelCenter.z }, coordinateConfig);
      return { elementId: endpoint.elementId, x: point.x, z: point.z };
    };
    const controller = new AbortController();
    campusRouteStore.begin(requestKey);
    getJson(routeQuery(toSim(from), toSim(to)), { signal: controller.signal })
      .then((body) => campusRouteStore.resolve(requestKey, parseRoute(body)))
      .catch((error) => {
        if (error?.name === "AbortError") return;
        const message = error instanceof SimulationHttpError && error.detail ? error.detail : describeSimulationError(error);
        if (message === null) throw error;
        campusRouteStore.fail(requestKey, message);
      });
    return () => controller.abort();
  }, [requestKey, modelCenter, coordinateConfig, from, to]);

  const drawing = useMemo(() => {
    if (!route) return null;
    // 교통망 선의 잔떨림과 꺾인 마디를 다듬고(smoothPolyline), 꼭짓점에서 이어지는 띠 하나로 그린다(polylineStrip).
    const flat = smoothPolyline(route.points.map(([x, z]) => {
      const world = simulationToThree({ x, y: 0, z }, coordinateConfig);
      return [world.x, world.z];
    }), { tolerance: SMOOTH_TOLERANCE_M * scale });
    const strip = polylineStrip(flat, RIBBON_HALF_WIDTH_M * scale);
    const onGround = ([x, z]) => [x, resolveHeight({ x, z }) + RIBBON_LIFT, z];
    const positions = strip.left.flatMap((left, i) => [...onGround(left), ...onGround(strip.right[i])]);
    const indices = flat.slice(1).flatMap((_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    const chevrons = routeChevrons(flat, { spacing: CHEVRON_SPACING_M * scale }).map((mark) => ({
      ...mark, y: resolveHeight({ x: mark.x, z: mark.z }) + CHEVRON_LIFT,
    }));
    const lift = (point) => [point[0], resolveHeight({ x: point[0], z: point[1] }) + MARKER_LIFT, point[1]];
    return { geometry, chevrons, start: lift(flat[0]), end: lift(flat.at(-1)) };
  }, [route, coordinateConfig, resolveHeight, scale]);
  const chevron = useMemo(() => chevronGeometry(CHEVRON_SIZE_M * scale), [scale]);

  useEffect(() => () => drawing?.geometry.dispose(), [drawing]);
  useEffect(() => () => chevron.dispose(), [chevron]);
  useEffect(() => { invalidate(); }, [invalidate, drawing, labelsHidden]);

  if (!drawing) return null;
  return (
    <group name="campus-route">
      <mesh geometry={drawing.geometry} renderOrder={4} raycast={() => null}>
        <meshBasicMaterial color={COLOR} transparent opacity={0.78} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-8} />
      </mesh>
      {drawing.chevrons.map((mark) => (
        // ShapeGeometry는 xy 평면에 있다: x축으로 눕히면 화살표 끝(+y)이 -z를 가리키므로, 진행 방향 angle(+z 기준)에 π를 더한다.
        <mesh key={`${mark.x}:${mark.z}`} geometry={chevron} position={[mark.x, mark.y, mark.z]} rotation={[-Math.PI / 2, 0, mark.angle + Math.PI, "YXZ"]} renderOrder={5} raycast={() => null}>
          <meshBasicMaterial color={WHITE} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      <EndpointMarker position={drawing.start} role="from" name={from?.name ?? ""} hidden={labelsHidden} />
      <EndpointMarker position={drawing.end} role="to" name={to?.name ?? ""} hidden={labelsHidden} />
    </group>
  );
}
