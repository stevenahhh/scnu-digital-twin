import assert from "node:assert/strict";
import test from "node:test";
import {
  SKY_OVERRIDES,
  mapWeatherEffects,
  precipitationKindFromPty,
  precipitationKindFromWmo,
  precipitationParticleCount,
  precipitationVolume,
} from "./weatherEffects.mjs";

test("KMA precipitation types map to rain, sleet and snow", () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 7, 4].map(precipitationKindFromPty), [null, "rain", "sleet", "snow", "rain", "sleet", "snow", null]);
});

test("WMO weather codes map drizzle, rain and storms to rain and snow codes to snow", () => {
  assert.deepEqual([0, 3, 45, 51, 63, 67, 80, 95, 71, 77, 85, 86].map(precipitationKindFromWmo),
    [null, null, null, "rain", "rain", "rain", "rain", "rain", "snow", "snow", "snow", "snow"]);
});

test("a clear sky has no effects, cloud cover above 40 % greys the sky and precipitation sets kind and strength", () => {
  assert.deepEqual(mapWeatherEffects(null), { overcast: 0, precipitationKind: null, precipitationIntensity: 0 });
  assert.equal(mapWeatherEffects({ cloudCover: 0.4, precipitation: 0, kind: null }).overcast, 0);
  assert.equal(mapWeatherEffects({ cloudCover: 1, precipitation: 0, kind: null }).overcast, 1);
  const half = mapWeatherEffects({ cloudCover: 0.7, precipitation: 0, kind: null }).overcast;
  assert.ok(half > 0.3 && half < 0.7);
  const drizzle = mapWeatherEffects({ cloudCover: 1, precipitation: 0.3, kind: "rain" });
  const downpour = mapWeatherEffects({ cloudCover: 1, precipitation: 5, kind: "rain" });
  assert.equal(drizzle.precipitationKind, "rain");
  assert.ok(drizzle.precipitationIntensity > 0 && drizzle.precipitationIntensity < downpour.precipitationIntensity);
  assert.equal(downpour.precipitationIntensity, 1);
  // a kind without any precipitation amount draws nothing
  assert.equal(mapWeatherEffects({ cloudCover: 1, precipitation: 0, kind: "snow" }).precipitationKind, null);
  // an older observation without kind still falls back to the snow flag
  assert.equal(mapWeatherEffects({ cloudCover: 1, precipitation: 1, snow: true }).precipitationKind, "snow");
});

test("the manual sky choices cover clear, overcast, rain and snow", () => {
  assert.deepEqual(Object.keys(SKY_OVERRIDES), ["clear", "overcast", "rain", "snow"]);
  assert.equal(mapWeatherEffects(SKY_OVERRIDES.clear).overcast, 0);
  assert.equal(mapWeatherEffects(SKY_OVERRIDES.overcast).precipitationKind, null);
  assert.equal(mapWeatherEffects(SKY_OVERRIDES.overcast).overcast, 1);
  assert.equal(mapWeatherEffects(SKY_OVERRIDES.rain).precipitationKind, "rain");
  assert.equal(mapWeatherEffects(SKY_OVERRIDES.snow).precipitationKind, "snow");
  for (const observation of Object.values(SKY_OVERRIDES)) assert.equal(observation.source, "override");
});

test("particle counts follow kind, strength and render quality", () => {
  assert.equal(precipitationParticleCount(null, 1, "high"), 0);
  assert.equal(precipitationParticleCount("rain", 0, "high"), 0);
  const high = precipitationParticleCount("rain", 1, "high");
  assert.ok(high > precipitationParticleCount("rain", 1, "low"));
  assert.ok(high > precipitationParticleCount("rain", 0.3, "high"));
  assert.ok(precipitationParticleCount("snow", 1, "medium") > 0);
});

test("the precipitation volume grows with the camera distance within limits", () => {
  const near = precipitationVolume(20);
  const far = precipitationVolume(2000);
  assert.ok(near.halfWidth >= 60 && far.halfWidth <= 420);
  assert.ok(precipitationVolume(300).halfWidth > near.halfWidth);
  assert.ok(far.height > far.halfWidth);
});
