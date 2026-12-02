import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { basisuArgs } from "./ktx2.mjs";

test("shipped mipmapped Basis textures can upload to block-compressed WebGL formats", () => {
  const file = readFileSync(new URL("../../public/campus-v2.glb", import.meta.url));
  const jsonEnd = 20 + file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString("utf8", 20, jsonEnd));
  for (const image of gltf.images.filter(image => image.mimeType === "image/ktx2")) {
    const start = jsonEnd + 8 + gltf.bufferViews[image.bufferView].byteOffset;
    if (file.readUInt32LE(start + 40) <= 1) continue;
    for (const field of [20, 24]) assert.equal(file.readUInt32LE(start + field) % 4, 0, `image bufferView ${image.bufferView}`);
  }
});

test("colour textures are ETC1S with sRGB metrics, data textures ETC1S linear", () => {
  assert.deepEqual(basisuArgs(["baseColorTexture"]), ["-ktx2", "-mipmap", "-etc1s"]);
  assert.deepEqual(basisuArgs(["baseColorTexture", "emissiveTexture"]), ["-ktx2", "-mipmap", "-etc1s"]);
  assert.deepEqual(basisuArgs(["occlusionTexture"]), ["-ktx2", "-mipmap", "-etc1s", "-linear"]);
  assert.deepEqual(basisuArgs(["metallicRoughnessTexture"]), ["-ktx2", "-mipmap", "-etc1s", "-linear"]);
});

test("normal maps are ETC1S by default and UASTC on request", () => {
  assert.deepEqual(basisuArgs(["normalTexture"]), ["-ktx2", "-mipmap", "-etc1s", "-linear", "-normal_map"]);
  assert.deepEqual(basisuArgs(["normalTexture"], { normals: "uastc" }), ["-ktx2", "-mipmap", "-uastc", "-uastc_rdo_l", "2", "-linear", "-normal_map"]);
});

// All-UASTC D4 maps made campus-v2.glb 162 MB, over GitHub's 100 MB file limit. With only the 12 D4 normal maps in
// UASTC they were still 52.7 MB of the 93.4 MB file, so they are max-quality ETC1S like the other D4 maps
// (user decision 2026-11-10: "D4 노멀맵: ETC1S로 통일").
test("D4 maps are max-quality ETC1S, normal maps included, without changing campus defaults", () => {
  assert.deepEqual(basisuArgs(["baseColorTexture"], { d4: true }), ["-ktx2", "-mipmap", "-etc1s", "-q", "255"]);
  assert.deepEqual(basisuArgs(["metallicRoughnessTexture"], { d4: true }), ["-ktx2", "-mipmap", "-etc1s", "-q", "255", "-linear"]);
  assert.deepEqual(basisuArgs(["baseColorTexture"]), ["-ktx2", "-mipmap", "-etc1s"]);
  assert.deepEqual(basisuArgs(["normalTexture"], { d4: true }), ["-ktx2", "-mipmap", "-etc1s", "-q", "255", "-linear", "-normal_map"]);
  assert.deepEqual(basisuArgs(["normalTexture"], { d4: true, normals: "uastc" }), ["-ktx2", "-mipmap", "-etc1s", "-q", "255", "-linear", "-normal_map"]);
});
