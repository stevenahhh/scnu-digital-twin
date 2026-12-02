import assert from "node:assert/strict";
import test from "node:test";
import { CLEAR_COLOR_FLOOR_HEX, NIGHT_SKY_SRGB, getClearColor, getFogColor, getOvercastSkySrgb, getSkyNightMix } from "./atmosphere.mjs";

const DEG = Math.PI / 180;

test("fog colour matches the night and day scene backgrounds at the ends of the palette", () => {
  assert.equal(getFogColor(-10 * DEG), "#09111d");
  assert.equal(getFogColor(0), "#09111d");
  assert.equal(getFogColor(6 * DEG), "#e6d6c6");
  assert.equal(getFogColor(25 * DEG), "#d6e0e6");
  assert.equal(getFogColor(70 * DEG), "#d6e0e6");
});

test("sky night fade is off with the sun up, monotonic through twilight and full by -12 deg", () => {
  assert.equal(getSkyNightMix(10 * DEG), 0);
  assert.equal(getSkyNightMix(0), 0);
  assert.equal(getSkyNightMix(-12 * DEG), 1);
  assert.equal(getSkyNightMix(-40 * DEG), 1);
  let previous = 0;
  for (let degrees = 0; degrees >= -12; degrees -= 0.5) {
    const mix = getSkyNightMix(degrees * DEG);
    assert.ok(mix >= previous, `mix decreased at ${degrees} deg`);
    previous = mix;
  }
});

test("the faded night sky ends on the night fog colour", () => {
  const hex = `#${NIGHT_SKY_SRGB.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
  assert.equal(hex, getFogColor(-20 * DEG));
});

test("the clear colour follows the fog and is never darker than the dark-theme floor", () => {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (let degrees = -90; degrees <= 90; degrees += 1) {
    const clear = getClearColor(degrees * DEG);
    assert.ok(lum(clear) >= lum(CLEAR_COLOR_FLOOR_HEX), `too dark at ${degrees} deg`);
    assert.equal(clear, getFogColor(degrees * DEG));
  }
});

const DEG_ = Math.PI / 180;
const grey = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b);
};

test("an overcast day greys the fog, the night fog stays night and no cloud changes nothing", () => {
  assert.equal(getFogColor(25 * DEG_, 0), getFogColor(25 * DEG_));
  const overcast = getFogColor(25 * DEG_, 1);
  assert.notEqual(overcast, getFogColor(25 * DEG_));
  assert.ok(grey(overcast) < grey(getFogColor(25 * DEG_)), "less saturated than the clear day haze");
  assert.equal(getFogColor(-10 * DEG_, 1), getFogColor(-10 * DEG_));
});

test("the overcast sky colour is a light grey by day and the night colour at night", () => {
  const day = getOvercastSkySrgb(40 * DEG_);
  assert.ok(day.every((v) => v > 0.55 && v < 0.85));
  assert.deepEqual(getOvercastSkySrgb(-20 * DEG_), NIGHT_SKY_SRGB);
});
