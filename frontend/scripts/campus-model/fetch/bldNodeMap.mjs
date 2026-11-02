#!/usr/bin/env bun
// One-time seed. Existing curated records are validated, never replaced.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3, ShapeUtils, Vector2, Vector3 } from "three";
import { loadSourceModel, meshFootprint, toModelRing } from "../stages/sources.mjs";
import { sceneToTm, wgs84ToTm } from "../../../src/geo/epsg5186.mjs";
import { convexOverlapArea } from "../lib/partition.mjs";
import { ringArea } from "../lib/geometry.mjs";
import { validate } from "../lib/schemas.mjs";

const output = fileURLToPath(new URL("../data/bld-node-map.json", import.meta.url));
if (existsSync(output)) {
  const result = validate("bldNodeMap", JSON.parse(readFileSync(output, "utf8")));
  if (!result.ok) throw new Error(result.errors.join("\n"));
  console.log("bld-node-map: curated map already exists and validates");
} else {
  const gis = JSON.parse(readFileSync(new URL("../data/gis-buildings.json", import.meta.url), "utf8"));
  const triangles = (rings) => {
    const vectors = rings.map((ring) => ring.map(([x, z]) => new Vector2(x, z)));
    const vertices = rings.flat();
    return ShapeUtils.triangulateShape(vectors[0], vectors.slice(1)).map((face) => face.map((i) => vertices[i]));
  };
  const bounds = (points) => [0, 1].map((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]);
  const records = gis.buildings.filter((b) => !["removed", "demolished"].includes(b.status)).map((b) => {
    const polygons = b.polygons.map((p) => p.map(toModelRing));
    const box = bounds(polygons.flat(2));
    const tmBox = bounds(b.polygons.flat(2).map(([lon, lat]) => wgs84ToTm(lon, lat)));
    return { ...b, box, triangles: polygons.flatMap(triangles), centre: tmBox.map(([lo, hi]) => (lo + hi) / 2) };
  });
  const source = await loadSourceModel();
  const buildings = source.scene.children.flatMap((object, i) => {
    const node = source.rawNames[i];
    if (!object.isMesh || !node.startsWith("BLD_")) return [];
    const footprint = meshFootprint(object);
    const parts = triangles([footprint.outer, ...footprint.holes]);
    const area = parts.reduce((sum, t) => sum + Math.abs(ringArea(t)), 0);
    const box = bounds(footprint.outer);
    const candidates = records.filter((r) => r.box.every(([lo, hi], axis) => hi >= box[axis][0] && lo <= box[axis][1])).map((r) => {
      const overlap = parts.reduce((sum, t) => sum + r.triangles.reduce((a, q) => a + convexOverlapArea(t, q), 0), 0);
      const otherArea = r.triangles.reduce((sum, t) => sum + Math.abs(ringArea(t)), 0);
      return { footprintSource: r.footprintSource, pnu: r.pnu, gisCentreTm: r.centre, iou: overlap / (area + otherArea - overlap) };
    }).sort((a, b) => b.iou - a.iou);
    const best = candidates[0];
    const centre = new Box3().setFromObject(object).getCenter(new Vector3());
    const matched = best?.iou >= 0.5;
    return [{
      node,
      gis: matched ? { footprintSource: best.footprintSource, pnu: best.pnu } : null,
      gisCentreTm: matched ? best.gisCentreTm : null,
      uniCentreScene: [centre.x, centre.z],
      uniCentreTm: sceneToTm(centre.x, centre.z),
      iou: best?.iou ?? 0,
      curated: false,
      ...(!matched ? { candidates: candidates.slice(0, 3) } : {}),
    }];
  });
  writeFileSync(output, `${JSON.stringify({ version: 1, buildings }, null, 2)}\n`);
  const result = validate("bldNodeMap", { buildings });
  console.log(`bld-node-map: ${buildings.length} entries; ${result.errors.length} curation errors`);
  for (const error of result.errors) console.log(error);
}
