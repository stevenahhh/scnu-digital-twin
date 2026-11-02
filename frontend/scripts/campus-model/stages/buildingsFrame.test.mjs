import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildBuildings } from "./buildings.mjs";
import { ringArea, ringCentroid } from "../lib/geometry.mjs";
import { toModelRing } from "./sources.mjs";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const bldNodeMap = json("../data/bld-node-map.json");
const footprints = [...json("../data/gis-buildings.json").buildings, ...json("../data/vr-buildings.json").buildings];
const bytes = readFileSync(new URL("../../../public/uni.glb", import.meta.url));
const sourceJson = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", resolve, reject));
gltf.scene.updateMatrixWorld(true);
const source = { scene: gltf.scene, rawNames: sourceJson.scenes[0].nodes.map((i) => sourceJson.nodes[i].name) };
const inputs = { source, footprints, bldNodeMap, roadZones: [], heightAt: () => 0 };

test("D4, E3 and a LOD4 building use their mapped GIS parts without an extra translation", async () => {
  const selected = await buildBuildings({ inputs, glb: null, selectOnly: true });
  // E3's original selectable node is BLD_E3; do not invent a BLD_SCNU_E3 alias.
  for (const node of ["BLD_D4", "BLD_E3", "BLD_B7"]) {
    const row = bldNodeMap.buildings.find((r) => r.node === node);
    const record = footprints.find((r) => r.footprintSource === row.gis.footprintSource);
    const building = selected.selectableBuildings.find((b) => b.nodeName === node);
    assert.equal(building.parts.length, record.polygons.length, node);
    record.polygons.forEach((polygon, i) => {
      const want = ringCentroid(toModelRing(polygon[0]));
      const got = ringCentroid(building.parts[i].outer);
      assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 1e-6, `${node} part ${i}: ${got} != ${want}`);
    });
  }
});

test("a map pointing D4 at another record fails with the node id", async () => {
  const wrong = structuredClone(bldNodeMap);
  wrong.buildings.find((r) => r.node === "BLD_D4").gis = { ...wrong.buildings.find((r) => r.node === "BLD_E3").gis };
  await assert.rejects(buildBuildings({ inputs: { ...inputs, bldNodeMap: wrong }, glb: null, selectOnly: true }), /bld-node-map.*BLD_D4|BLD_D4.*bld-node-map/);
});

test("the two library nodes partition the cadastral area without duplicating it", async () => {
  const selected = await buildBuildings({ inputs, glb: null, selectOnly: true });
  const library = selected.selectableBuildings.filter((b) => ["BLD_C1", "BLD_C1.001"].includes(b.nodeName));
  const record = footprints.find((r) => r.footprintSource.endsWith("record 300791"));
  const expected = record.polygons.reduce((sum, [outer, ...holes]) => sum + Math.abs(ringArea(toModelRing(outer))) - holes.reduce((n, h) => n + Math.abs(ringArea(toModelRing(h))), 0), 0);
  const area = library.flatMap((b) => b.parts).reduce((sum, p) => sum + Math.abs(ringArea(p.outer)) - p.holes.reduce((n, h) => n + Math.abs(ringArea(h)), 0), 0);
  assert.equal(library.length, 2);
  assert.ok(Math.abs(area - expected) < 1e-5, `library ${area} != cadastral ${expected}`);
});

test("frame migration keeps records excluded from the original building set unmodelled", async () => {
  const selected = await buildBuildings({ inputs, glb: null, selectOnly: true });
  const sources = new Set(selected.campusBuildings.map((b) => b.footprintSource));
  for (const record of bldNodeMap.unmodelledSources) assert.equal(sources.has(record.footprintSource), false, record.footprintSource);
});
