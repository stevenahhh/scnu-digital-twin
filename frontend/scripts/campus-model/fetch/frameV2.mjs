#!/usr/bin/env bun
// Print the frame anchor from source evidence; never derive it from the rebuilt GLB.
import { readFileSync } from "node:fs";
import { Box3, Vector3 } from "three";
import { loadSourceModel } from "../stages/sources.mjs";
import { D4_SCENE_ANCHOR, tmToScene, wgs84ToTm } from "../../../src/geo/epsg5186.mjs";

const gis = JSON.parse(readFileSync(new URL("../data/gis-buildings.json", import.meta.url), "utf8"));
const map = JSON.parse(readFileSync(new URL("../data/bld-node-map.json", import.meta.url), "utf8"));
const mapping = map.buildings.find((b) => b.node === "BLD_D4");
const record = gis.buildings.find((b) => b.footprintSource === mapping.gis.footprintSource);
const points = record.polygons.flat(2).map(([lon, lat]) => wgs84ToTm(lon, lat));
const gisD4CentreTm = [0, 1].map((i) => (Math.min(...points.map((p) => p[i])) + Math.max(...points.map((p) => p[i]))) / 2);
const source = await loadSourceModel();
const object = source.scene.children[source.rawNames.indexOf("BLD_D4")];
const box = new Box3().setFromObject(object).getCenter(new Vector3());
const uniD4CentreScene = [box.x, box.z];
const projected = tmToScene(...gisD4CentreTm);
const residualScene = uniD4CentreScene.map((n, i) => n - projected[i]);
const anchor = [D4_SCENE_ANCHOR.x, D4_SCENE_ANCHOR.z].map((n, i) => Number((n + residualScene[i]).toFixed(3)));
console.log(JSON.stringify({ footprintSource: record.footprintSource, gisD4CentreTm, uniD4CentreScene, residualScene, D4_SCENE_ANCHOR: { x: anchor[0], z: anchor[1] } }, null, 2));
