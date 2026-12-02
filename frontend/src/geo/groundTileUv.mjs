import { sceneToTm } from "./epsg5186.mjs";

// All tiled ground parcels share this survey-grid origin, up to whole repeats.
export function planarTileUv(x, z, size) {
  const [east, north] = sceneToTm(x, z);
  return [
    east / size - Math.floor(243000 / size),
    Math.ceil(265000 / size) - north / size,
  ];
}
