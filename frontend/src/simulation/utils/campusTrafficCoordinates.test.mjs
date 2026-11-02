import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CAMPUS_TRAFFIC_COORDINATE_CONFIG, campusModelCenter } from "./campusTrafficCoordinates.mjs";
import { tmToScene, tmToSimulation } from "../../geo/epsg5186.mjs";
import { simulationToThree } from "./coordinateTransform.js";
import { glbNodeBoxes, readGlbJson } from "../../vworld/labelAnchors.mjs";

// Original-asset reference positions remain the v1 compatibility fixture.
const V1_DISPLAY_TARGETS = {
  BLD_D4: [-214.35, -93.25],
  BLD_D3: [-161.23, -68.59],
  BLD_D2: [-129.92, -119.53],
  BLD_C1: [-61.76, -92.11],
  BLD_E1: [-29.27, -11.69],
  BLD_A1: [42.21, 38.64],
};

async function loadCampusScene() {
  const file = await readFile(new URL("../../../public/uni.glb", import.meta.url));
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  return gltf.scene;
}

test("recentering on the BLD_D4 anchor puts every simulation reference building on its uni.glb building", async () => {
  const scene = await loadCampusScene();
  const centerOf = (name) => new THREE.Box3().setFromObject(scene.getObjectByName(name)).getCenter(new THREE.Vector3());
  const d4 = centerOf("BLD_D4");
  const center = campusModelCenter([d4.x, d4.y, d4.z]);

  for (const [id, [x, z]] of Object.entries(V1_DISPLAY_TARGETS)) {
    const building = centerOf(id);
    const error = Math.hypot(building.x - center.x - x, building.z - center.z - z);
    assert.ok(error < 0.05, `${id} is ${error.toFixed(2)} scene units away from the simulation frame`);
  }
});

// Measured from the generated v2 GLB; frame-v2-asset.json records the raw boxes.
const DISPLAY_TARGETS = {
  BLD_D4: [-211.93015, -93.526104],
  BLD_D3: [-156.399731, -67.428608],
  BLD_D2: [-126.518323, -118.101406],
  BLD_C1: [-52.281514, -91.008457],
  BLD_E1: [-24.380375, -10.299541],
  BLD_A1: [44.785541, 38.545677],
};

test("Frame v2 display references agree with the actual generated GLB", async () => {
  const json = readGlbJson(await readFile(new URL("../../../public/campus-v2.glb", import.meta.url)));
  assert.equal(json.asset.extras.frameVersion, 2);
  const boxes = glbNodeBoxes(json);
  const middle = box => box[0].map((value, i) => (value + box[1][i]) / 2);
  const center = campusModelCenter(middle(boxes.get("BLD_D4")), undefined, json.asset.extras);
  for (const [id, [x, z]] of Object.entries(DISPLAY_TARGETS)) {
    const actual = middle(boxes.get(id));
    assert.ok(Math.hypot(actual[0] - center.x - x, actual[2] - center.z - z) < 0.05, id);
  }
});

test("the frontend traffic origin agrees with coordinate_transform.json", async () => {
  const backend = JSON.parse(await readFile(new URL("../../../../backend/simulation/data/coordinate_transform.json", import.meta.url), "utf8"));
  assert.deepEqual(CAMPUS_TRAFFIC_COORDINATE_CONFIG.origin, backend.origin, "coordinate_transform.json origin differs from frontend");
});

test("Frame v2 places simulation agents on the same geodetic scene points", () => {
  const anchor = { epsg5186: [243507.2124942176, 263879.32050787995], scene: [46.51354646285066, -266.574291627289] };
  const frame = { frameVersion: 2, anchor };
  const center = campusModelCenter([anchor.scene[0], 30, anchor.scene[1]], CAMPUS_TRAFFIC_COORDINATE_CONFIG, frame);
  for (const tm of [anchor.epsg5186, [243800, 263700], [244100, 263900]]) {
    const raw = tmToScene(...tm);
    const agent = simulationToThree({ ...tmToSimulation(...tm), y: 0 }, CAMPUS_TRAFFIC_COORDINATE_CONFIG);
    assert.ok(Math.hypot(raw[0] - center.x - agent.x, raw[1] - center.z - agent.z) < 1e-9, `agent and model differ at ${tm}`);
  }
});
