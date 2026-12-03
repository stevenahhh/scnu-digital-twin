import test from "node:test";
import assert from "node:assert/strict";
import { capShadowMapSizes } from "../lighting/shadowCascades.mjs";
import {
  QUALITY_EFFECTS,
  QUALITY_RENDERER,
  capCanvasDpr,
  QUALITY_STORAGE_KEY,
  QUALITY_TIERS,
  parseQuality,
  pickDefaultQuality,
  readStoredQuality,
  resolveInitialQuality,
  writeStoredQuality,
} from "./qualityPreset.mjs";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    values,
  };
}

const throwingStorage = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("QuotaExceededError"); },
};

test("only the three tiers parse; low mounts no post-processing", () => {
  assert.deepEqual(QUALITY_TIERS, ["low", "medium", "high"]);
  assert.equal(parseQuality("high"), "high");
  assert.equal(parseQuality("ultra"), null);
  assert.equal(parseQuality(null), null);
  assert.equal(QUALITY_EFFECTS.low, null);
  assert.equal(QUALITY_EFFECTS.medium.bloom, false);
  assert.equal(QUALITY_EFFECTS.high.bloom, true);
  // No screen-space AO (or any other ray-marched pass) on any tier: the baked AO atlases replace it.
  for (const tier of QUALITY_TIERS) assert.equal(QUALITY_EFFECTS[tier]?.ao, undefined);
});

test("tiers set the renderer cost: DPR cap and shadow cascades (low static, medium 2, high 3)", () => {
  assert.deepEqual(
    QUALITY_TIERS.map((tier) => [QUALITY_RENDERER[tier].maxDpr, [...QUALITY_RENDERER[tier].shadowMapSizes]]),
    [[1, [1024]], [1.5, [2048, 2048]], [2, [2048, 2048, 4096]]],
  );
  // Phones cap every cascade at 1024; desktop GPUs keep the request, small-texture GPUs their limit.
  const phone = { maxTextureSize: 16384, isMobile: true };
  const desktop = { maxTextureSize: 16384, isMobile: false };
  assert.deepEqual(capShadowMapSizes(QUALITY_RENDERER.high.shadowMapSizes, phone), [1024, 1024, 1024]);
  assert.deepEqual(capShadowMapSizes(QUALITY_RENDERER.high.shadowMapSizes, desktop), [2048, 2048, 4096]);
  assert.deepEqual(capShadowMapSizes(QUALITY_RENDERER.medium.shadowMapSizes, desktop), [2048, 2048]);
  assert.deepEqual(capShadowMapSizes([8192], desktop), [4096]);
  assert.deepEqual(capShadowMapSizes(QUALITY_RENDERER.high.shadowMapSizes, { maxTextureSize: 2048, isMobile: false }), [2048, 2048, 2048]);
  // Shadow-map memory, 4 bytes per texel (추정): desktop 4 / 32 / 96 MB, phone 4 / 8 / 12 MB.
  const megabytes = (sizes) => sizes.reduce((sum, size) => sum + size * size * 4, 0) / 1048576;
  assert.deepEqual(QUALITY_TIERS.map((tier) => megabytes(capShadowMapSizes(QUALITY_RENDERER[tier].shadowMapSizes, desktop))), [4, 32, 96]);
  assert.deepEqual(QUALITY_TIERS.map((tier) => megabytes(capShadowMapSizes(QUALITY_RENDERER[tier].shadowMapSizes, phone))), [4, 8, 12]);
});

test("the canvas DPR is the tier cap alone, with no lowering while the camera moves", () => {
  assert.deepEqual(capCanvasDpr(1), [1, 1]);
  assert.deepEqual(capCanvasDpr(1.5), [1, 1.5]);
  assert.deepEqual(capCanvasDpr(2), [1, 2]);
  assert.deepEqual(QUALITY_TIERS.map((tier) => capCanvasDpr(QUALITY_RENDERER[tier].maxDpr)), [[1, 1], [1, 1.5], [1, 2]]);
});

test("default tier follows the GPU name and pixel ratio", () => {
  const apple = "ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)";
  assert.equal(pickDefaultQuality({ renderer: apple, devicePixelRatio: 2 }), "high");
  assert.equal(pickDefaultQuality({ renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)", devicePixelRatio: 3 }), "medium");
  assert.equal(pickDefaultQuality({ renderer: "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)", devicePixelRatio: 1 }), "medium");
  assert.equal(pickDefaultQuality({ renderer: "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)", devicePixelRatio: 2 }), "low");
  assert.equal(pickDefaultQuality({ renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))", devicePixelRatio: 1 }), "low");
  assert.equal(pickDefaultQuality({ renderer: "Apple GPU", devicePixelRatio: 3, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" }), "low");
  assert.equal(pickDefaultQuality(), "medium");
});

test("URL override beats the stored choice, and neither means auto-detect later", () => {
  const storage = memoryStorage({ [QUALITY_STORAGE_KEY]: "medium" });
  assert.deepEqual(resolveInitialQuality({ search: "?quality=high", storage }), { tier: "high", source: "url" });
  assert.deepEqual(resolveInitialQuality({ search: "?quality=bogus", storage }), { tier: "medium", source: "stored" });
  assert.deepEqual(resolveInitialQuality({ search: "", storage: memoryStorage() }), { tier: null, source: "auto" });
});

test("stored values round-trip and storage failures fall back instead of throwing", () => {
  const storage = memoryStorage();
  assert.equal(writeStoredQuality(storage, "high"), true);
  assert.equal(storage.values.get(QUALITY_STORAGE_KEY), "high");
  assert.equal(readStoredQuality(storage), "high");
  storage.setItem(QUALITY_STORAGE_KEY, "garbage");
  assert.equal(readStoredQuality(storage), null);
  assert.equal(readStoredQuality(throwingStorage), null);
  assert.equal(writeStoredQuality(throwingStorage, "low"), false);
  assert.deepEqual(resolveInitialQuality({ storage: throwingStorage }), { tier: null, source: "auto" });
});

test("the single storage guard also survives a localStorage getter that throws", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    assert.equal(readStoredQuality(undefined), null);
    assert.equal(writeStoredQuality(undefined, "high"), false);
    assert.deepEqual(resolveInitialQuality({ search: "" }), { tier: null, source: "auto" });
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});
