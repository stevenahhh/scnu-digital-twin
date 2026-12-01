import assert from "node:assert/strict";
import test from "node:test";
import { densifyPolyline, polylineStrip, smoothPolyline } from "./polyline.mjs";

const turn = (a, b, c) => {
  const angle = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
};

test("smoothing drops jitter and straight-line points but keeps both ends", () => {
  const jitter = [[0, 0], [10, 0.4], [20, -0.3], [30, 0.2], [40, 0]];
  assert.deepEqual(smoothPolyline(jitter), [[0, 0], [40, 0]]);
});

test("smoothing rounds a right-angle corner into gentle turns", () => {
  const smooth = smoothPolyline([[0, 0], [20, 0], [20, 20]]);
  assert.deepEqual([smooth[0], smooth.at(-1)], [[0, 0], [20, 20]]);
  assert.ok(smooth.length > 3);
  for (let i = 1; i + 1 < smooth.length; i += 1) assert.ok(turn(smooth[i - 1], smooth[i], smooth[i + 1]) < Math.PI / 4);
});

test("the strip runs at half width on both sides and meets at corners without gaps", () => {
  const straight = polylineStrip([[0, 0], [10, 0]], 1);
  assert.deepEqual(straight, { left: [[0, 1], [10, 1]], right: [[0, -1], [10, -1]] });
  const corner = polylineStrip([[0, 0], [10, 0], [10, 10]], 1);
  const close = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-9);
  assert.ok(close(corner.left[1], [9, 1]) && close(corner.right[1], [11, -1]));
});

test("densifying splits every piece longer than the limit evenly and keeps the corners", () => {
  assert.deepEqual(densifyPolyline([[0, 0], [10, 0], [10, 3]], 4), [[0, 0], [10 / 3, 0], [20 / 3, 0], [10, 0], [10, 3]]);
  assert.deepEqual(densifyPolyline([[0, 0], [10, 0]], Number.POSITIVE_INFINITY), [[0, 0], [10, 0]]);
});
