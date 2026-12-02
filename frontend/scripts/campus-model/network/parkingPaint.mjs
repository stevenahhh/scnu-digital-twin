// Read the same packed parking triangles the dashboard renders. A row record
// alone can outlive a suppressed, clipped, or displaced paint mesh.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { fileURLToPath } from "node:url";
import { tmToScene } from "../../../src/geo/epsg5186.mjs";
import { pointInRing } from "../lib/geometry.mjs";

export async function loadPaintedDividers(model = fileURLToPath(new URL("../../../public/campus-v2.glb", import.meta.url))) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(model);
  const lots = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const editable = node.getExtras().editable;
    if (editable?.kind !== "parking" || !node.getMesh()) continue;
    const triangles = [], m = node.getWorldMatrix();
    for (const primitive of node.getMesh().listPrimitives()) {
      const pos = primitive.getAttribute("POSITION");
      const vertices = Array.from({ length: pos.getCount() }, (_, i) => {
        const [x,y,z] = pos.getElement(i, []);
        return [m[0]*x+m[4]*y+m[8]*z+m[12], m[2]*x+m[6]*y+m[10]*z+m[14]];
      });
      const indices = primitive.getIndices()?.getArray();
      for (let i = 0; i < (indices?.length ?? pos.getCount()); i += 3) {
        triangles.push([0,1,2].map(k => vertices[indices ? indices[i+k] : i+k]));
      }
    }
    lots.set(editable.id, triangles);
  }
  return (lot, frame, station, depth) => {
    const triangles = lots.get(lot);
    if (!triangles) return false;
    for (let step = 0; step <= 10; step++) {
      const along = .08 + step * (depth - .16) / 10;
      const p = tmToScene(...frame.at(station, along));
      if (!triangles.some(ring => pointInRing(p, ring))) return false;
    }
    return true;
  };
}
