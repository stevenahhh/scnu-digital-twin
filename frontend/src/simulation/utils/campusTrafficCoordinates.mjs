import { D4_ANCHOR_TM, SCENE_UNITS_PER_METRE, tmToScene } from '../../geo/epsg5186.mjs';

// The simulation network (backend routes.geojson) is in local east/north meters around the D4 coordinate
// 127.4764043, 34.9700548 (D4_ANCHOR), the anchor the VWorld dashboard also uses for its campus model and traffic overlay.
// `origin` is where simulation (0, 0), i.e. D4_ANCHOR, is drawn once CityModel recenters the model.
// backend/simulation/data/coordinate_transform.json and backend/build_mobility_data.py hold copies of it, and
// campusTrafficCoordinates.test.mjs and backend/tests/test_frame_origin_copies.py fail when they drift.
//
// Frame v2 (GLB asset.extras.frameVersion 2): D4_ANCHOR is the surveyed traffic origin.
// D4_LABEL_TARGET is the nominal GIS footprint centre used by camera presets; rendered roofs may extend beyond it.
// Frame v1 assets (uni.glb, no frameVersion) used the BLD_D4 mesh centre as their origin.
export const D4_LABEL_TARGET = Object.freeze({ x: -214.35, z: -93.251 });
// tmToScene(GIS BLD_D4 bbox centre [243507.55, 263879.65]) - tmToScene(D4_ANCHOR_TM), checked by the test.
export const D4_LABEL_OFFSET_V2 = Object.freeze({ x: 0.922, z: -2.011 });

export const CAMPUS_TRAFFIC_COORDINATE_CONFIG = Object.freeze({
  origin: { x: -215.272, y: 24, z: -91.24 },
  scale: SCENE_UNITS_PER_METRE,
  rotation_degrees: 0,
  invert_z: true,
});

// Frame v2 paint is baked in the GIS frame. Edited facades and roof overhangs
// move a building's mesh bounds independently of its surveyed footprint.
// Center the entire campus on the same geographic origin as the traffic.
export function campusModelCenter(d4AnchorPosition, { frameVersion, config = CAMPUS_TRAFFIC_COORDINATE_CONFIG } = {}) {
  const [x, z] = frameVersion >= 2
    ? tmToScene(...D4_ANCHOR_TM)
    : [d4AnchorPosition[0], d4AnchorPosition[2]];
  return {
    x: x - config.origin.x,
    z: z - config.origin.z,
  };
}
