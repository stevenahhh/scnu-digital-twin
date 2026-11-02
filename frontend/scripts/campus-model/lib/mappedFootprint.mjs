import { sceneToTm, tmToScene } from "../../../src/geo/epsg5186.mjs";
import { ringArea, ringCentroid } from "./geometry.mjs";
import { metres } from "./frame.mjs";
import { splitByLine } from "./partition.mjs";

// The mapping is the only selector; no proximity fallback may silently pick another record.
export function mappedFootprint(row, parts) {
  const matches = parts.filter((p) => p.footprintSource === row.gis.footprintSource);
  const fail = (reason) => { throw new Error(`bld-node-map ${row.node}: ${reason}`); };
  if (!matches.length) fail(`missing footprint ${row.gis.footprintSource}`);
  if (matches.some((p) => (p.pnu ?? null) !== row.gis.pnu)) fail("PNU differs from mapped record");
  const points = matches.flatMap((p) => p.outer.map(([x, z]) => sceneToTm(x, z)));
  const centre = [0, 1].map((axis) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2);
  const expected = row.recordCentreTm ?? row.gisCentreTm;
  if (Math.hypot(centre[0] - expected[0], centre[1] - expected[1]) > 0.05) fail("record centre differs from curated mapping");
  if (!row.partition) return matches;
  const { normal, offset, side } = row.partition;
  const signed = (p) => side * (normal[0] * p[0] + normal[1] * p[1] - offset);
  const clip = (ring) => {
    const tm = ring.map(([x, z]) => sceneToTm(x, z));
    const crossings = tm.filter((p, i) => signed(p) * signed(tm[(i + 1) % tm.length]) < 0).length;
    if (crossings > 2) fail("partition would split a ring into disconnected pieces");
    return splitByLine(tm, signed).inside?.map(([e, n]) => tmToScene(e, n));
  };
  return matches.flatMap((part) => {
    const outer = clip(part.outer);
    if (!outer) return [];
    // Current curated C1 record has no holes. A crossing hole needs a polygon
    // boolean operation, not a closed hole touching its new exterior.
    if (part.holes.some((hole) => {
      const signs = hole.map(([x, z]) => signed(sceneToTm(x, z)));
      return signs.some((n) => n < 0) && signs.some((n) => n > 0);
    })) fail("partition crosses a courtyard; curate separate polygons");
    return [{ ...part, outer, holes: part.holes.map(clip).filter(Boolean), centroid: ringCentroid(outer), areaMetres: Math.abs(ringArea(outer)) / metres(1) ** 2 }];
  });
}
