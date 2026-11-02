// Record validation shared by curated campus inputs. Errors begin with the owning id.
export function validate(kind, doc) {
  const errors = [];
  switch (kind) {
    case "bldNodeMap": {
      if (!Array.isArray(doc?.buildings)) return { ok: false, errors: ["bldNodeMap: buildings must be an array"] };
      const nodes = new Set();
      const records = new Map();
      const partitioned = new Set();
      const pair = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
      for (const row of doc.buildings) {
        const id = typeof row?.node === "string" ? row.node : "bldNodeMap";
        const fail = (reason) => errors.push(`${id}: ${reason}`);
        if (!/^BLD_.+/.test(id)) fail("node must be a BLD_* id");
        if (nodes.has(id)) fail("duplicate node");
        nodes.add(id);
        if (!pair(row?.uniCentreScene)) fail("uniCentreScene must contain two finite coordinates");
        if (!pair(row?.gisCentreTm)) fail("gisCentreTm must contain two finite coordinates");
        if (typeof row?.curated !== "boolean") fail("curated must be a boolean");
        if (row?.curated && !(typeof row.curationReason === "string" && row.curationReason.trim())) fail("curation requires a reason");
        if (!Number.isFinite(row?.iou) || row.iou < 0 || row.iou > 1) fail("iou must lie in [0, 1]");
        else if (!row.curated && row.iou < 0.5) fail("automatic GIS match requires IoU >= 0.5");
        if (!row?.gis || typeof row.gis.footprintSource !== "string" || !row.gis.footprintSource) {
          fail("gis association missing; curate this node before building");
          continue;
        }
        if (row.gis.pnu === null) {
          if (!(row.curated && row.footprintEstimated === true)) fail("non-cadastral source requires curated footprintEstimated:true");
        } else if (typeof row.gis.pnu !== "string" || !row.gis.pnu) fail("pnu must be a string or explicit null");
        const partition = row.partition;
        if (partition && !(row.curated && pair(partition.normal) && Math.abs(Math.hypot(...partition.normal) - 1) < 1e-9 && Number.isFinite(partition.offset) && [1, -1].includes(partition.side))) fail("partition requires a curated unit-normal halfplane");
        const key = row.gis.footprintSource;
        const other = records.get(key);
        const shared = !partitioned.has(key) && other?.partition && partition && other.curated && row.curated
          && other.partition.side === -partition.side
          && other.partition.offset === partition.offset
          && other.partition.normal.every((n, i) => n === partition.normal[i]);
        if (other && !shared) {
          fail(`duplicate GIS record also used by ${other.node}`);
          errors.push(`${other.node}: duplicate GIS record also used by ${id}`);
        } else {
          if (shared) partitioned.add(key);
          records.set(key, row);
        }
      }
      break;
    }
    default:
      errors.push(`${kind}: unknown schema kind`);
  }
  return { ok: errors.length === 0, errors };
}
