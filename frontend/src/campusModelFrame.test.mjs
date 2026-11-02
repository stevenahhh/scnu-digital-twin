import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { campusModelFrame } from "./campusModelAsset.mjs";

test("generated assets reject a missing frameVersion", () => {
  assert.throws(() => campusModelFrame({ version: "2.0" }, "/campus-v2.glb"), /frameVersion missing/);
});

test("Frame v2 accepts a complete anchor and leaves AO tags intact", () => {
  const asset = { version: "2.0", extras: { frameVersion: 2, anchor: { epsg5186: [243507, 263879], scene: [46, -266] }, aoLayout: "baked", aoAtlasSize: 2048 } };
  const original = structuredClone(asset);
  assert.equal(campusModelFrame(asset, "/campus-v2.glb"), 2);
  assert.deepEqual(asset, original);
  assert.throws(() => campusModelFrame({ ...asset, extras: { ...asset.extras, anchor: { epsg5186: [NaN, 1], scene: [1, 2] } } }, "/campus-v2.glb"), /anchor/);
});

test("the actual original uni asset remains a valid version-one model", () => {
  const bytes = readFileSync(new URL("../public/uni.glb", import.meta.url));
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  assert.equal(campusModelFrame(json.asset, "/uni.glb"), 1);
});
