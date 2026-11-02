import { SCENE_UNITS_PER_METRE, tmToSimulation } from '../../geo/epsg5186.mjs';
import { simulationToThree } from './coordinateTransform.js';

// The simulation network (backend routes.geojson) is in local east/north meters around the D4 coordinate
// 127.4764043, 34.9700548, the anchor the VWorld dashboard also uses for its campus model and traffic overlay.
// uni.glb keeps its legacy D4 label-anchor origin. Frame v2 uses the geodetic simulation origin;
// its GIS D4 centre is a different point. The backend JSON and mobility generator use the v2 frame.
export const CAMPUS_TRAFFIC_COORDINATE_CONFIG_V1 = Object.freeze({
  origin: { x: -214.35, y: 24, z: -93.251 },
  scale: SCENE_UNITS_PER_METRE,
  rotation_degrees: 0,
  invert_z: true,
});

// frameV2.mjs: the rounded transform moved by [+2.034, +1.532] scene units.
export const CAMPUS_TRAFFIC_COORDINATE_CONFIG = Object.freeze({
  ...CAMPUS_TRAFFIC_COORDINATE_CONFIG_V1,
  origin: { x: -212.316, y: 24, z: -91.719 },
});

// Both model and traffic use this recentering. v1 retains the original label-anchor contract;
// v2 relates its recorded GIS anchor to the unchanged simulation metre frame.
export function campusModelCenter(d4AnchorPosition, config, frame) {
  const coordinates = config ?? (frame?.frameVersion === 2 ? CAMPUS_TRAFFIC_COORDINATE_CONFIG : CAMPUS_TRAFFIC_COORDINATE_CONFIG_V1);
  if (frame?.frameVersion === 2) {
    // The GIS D4 centre is not the metre-frame origin. Use its geodetic anchor
    // rather than letting a rooftop attachment move every road under the agents.
    const world = simulationToThree(tmToSimulation(...frame.anchor.epsg5186), coordinates);
    return { x: frame.anchor.scene[0] - world.x, z: frame.anchor.scene[1] - world.z };
  }
  return {
    x: d4AnchorPosition[0] - coordinates.origin.x,
    z: d4AnchorPosition[2] - coordinates.origin.z,
  };
}
