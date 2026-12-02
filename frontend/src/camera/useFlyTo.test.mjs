import assert from "node:assert/strict";
import test from "node:test";
import { BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Scene } from "three";
import { createFlyTo, createSceneLookups, isFlyToEvent, prefersReducedMotion, FLY_TO_START_EVENT } from "./useFlyTo.mjs";

function fakeClock() {
  let time = 1000;
  const frames = [];
  return {
    now: () => time,
    requestFrame: (callback) => {
      frames.push(callback);
      return frames.length;
    },
    cancelFrame: (id) => {
      frames[id - 1] = null;
    },
    advance(ms) {
      time += ms;
      const pending = frames.splice(0, frames.length).filter(Boolean);
      for (const callback of pending) callback();
    },
    pendingFrames: () => frames.filter(Boolean).length,
  };
}

const from = { position: [0, 0, 0], target: [0, 0, 0] };
const to = { position: [100, 200, 300], target: [10, 20, 30] };

test("orbits around the target with cubic in-out timing and lands exactly on the target after the duration", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 800 });
  const applied = [];
  let finished = 0;
  const south = { position: [0, 100, 100], target: [0, 0, 0] };
  const east = { position: [100, 100, 0], target: [0, 0, 0] };
  engine.start({ from: south, to: east, apply: (view) => applied.push(view), onFinish: () => finished++ });
  assert.equal(engine.isActive(), true);
  assert.equal(applied.length, 0, "nothing is applied before the first frame");

  clock.advance(400);
  // halfway round at the same distance and tilt, not cutting the corner closer to the target
  const half = applied.at(-1).position;
  assert.ok(Math.abs(half[0] - half[2]) < 1e-9 && Math.abs(Math.hypot(...half) - Math.hypot(0, 100, 100)) < 1e-9);
  assert.equal(finished, 0);

  clock.advance(200);
  const turned = Math.atan2(applied.at(-1).position[0], applied.at(-1).position[2]) / (Math.PI / 2);
  assert.ok(turned > 0.75 && turned < 1, `eased-out progress at t=0.75 was ${turned}`);

  clock.advance(250);
  assert.deepEqual(applied.at(-1), east);
  assert.equal(finished, 1);
  assert.equal(engine.isActive(), false);
  assert.equal(clock.pendingFrames(), 0);
});

test("a flight can carry its own duration", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 800 });
  let finished = 0;
  engine.start({ from, to, durationMs: 300, apply: () => {}, onFinish: () => finished++ });
  clock.advance(310);
  assert.equal(finished, 1);
});

test("Legacy focus moves the eye and target along straight paths with quadratic timing", () => {
  const clock = fakeClock();
  const engine = createFlyTo(clock);
  const views = [];
  engine.start({ from, to, legacyFocus: true, apply: view => views.push(view) });
  for (const [ms, t] of [[200,.125],[200,.5],[200,.875],[200,1]]) {
    clock.advance(ms);
    assert.deepEqual(views.at(-1), {
      position: to.position.map(v => v*t), target: to.target.map(v => v*t),
    });
  }
  assert.equal(engine.isActive(), false);
});

test("a stalled rendering frame advances a capped flight by one small step", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 300, maxFrameStepMs: 40 });
  const views = [];
  engine.start({ from, to, apply: view => views.push(view) });
  clock.advance(500);
  assert.ok(views[0].target[0] > 0 && views[0].target[0] < 1);
  for (let i = 0; i < 7; i++) clock.advance(40);
  assert.deepEqual(views.at(-1), to);
  assert.equal(engine.isActive(), false);
});

test("cancel stops the flight, notifies onCancel and leaves no pending frame", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 800 });
  const applied = [];
  let cancelled = 0;
  engine.start({ from, to, apply: (view) => applied.push(view), onCancel: () => cancelled++ });
  clock.advance(100);
  assert.equal(engine.cancel(), true);
  assert.equal(cancelled, 1);
  assert.equal(engine.isActive(), false);
  const appliedBefore = applied.length;
  clock.advance(1000);
  assert.equal(applied.length, appliedBefore);
  assert.equal(engine.cancel(), false, "a second cancel is a no-op");
});

test("a new flight cancels the one in progress", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 800 });
  let firstCancelled = 0;
  let secondFinished = 0;
  engine.start({ from, to, apply: () => {}, onCancel: () => firstCancelled++ });
  clock.advance(100);
  engine.start({ from: to, to: from, apply: () => {}, onFinish: () => secondFinished++ });
  assert.equal(firstCancelled, 1);
  clock.advance(900);
  assert.equal(secondFinished, 1);
});

test("reduced motion jumps straight to the target without animating", () => {
  const clock = fakeClock();
  const engine = createFlyTo({ ...clock, durationMs: 800 });
  const applied = [];
  let finished = 0;
  engine.start({ from, to, apply: (view) => applied.push(view), reducedMotion: true, onFinish: () => finished++ });
  assert.deepEqual(applied, [to]);
  assert.equal(finished, 1);
  assert.equal(engine.isActive(), false);
  assert.equal(clock.pendingFrames(), 0);
});

test("prefersReducedMotion reads the media query and defaults to false without matchMedia", () => {
  const queries = [];
  const matchMedia = (query) => {
    queries.push(query);
    return { matches: true };
  };
  assert.equal(prefersReducedMotion(matchMedia), true);
  assert.deepEqual(queries, ["(prefers-reduced-motion: reduce)"]);
  assert.equal(prefersReducedMotion(() => ({ matches: false })), false);
  assert.equal(prefersReducedMotion(undefined), false);
});

test("fly-to start events are distinguishable from user interaction", () => {
  assert.equal(isFlyToEvent({ ...FLY_TO_START_EVENT }), true);
  assert.equal(isFlyToEvent({ type: "start" }), false);
  assert.equal(isFlyToEvent(undefined), false);
});

test("scene lookups resolve BLD_* bounds and terrain height, and are empty without a scene", () => {
  assert.deepEqual(createSceneLookups(null), {});
  const scene = new Scene();
  const building = new Mesh(new BoxGeometry(10, 20, 30), new MeshBasicMaterial());
  building.name = "BLD_TEST";
  building.position.set(100, 10, -50);
  const terrain = new Mesh(new PlaneGeometry(400, 400), new MeshBasicMaterial());
  terrain.name = "Topography_3";
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.y = 12;
  scene.add(building, terrain);
  scene.updateMatrixWorld(true);
  const { boundsOf, groundAt } = createSceneLookups(scene);
  assert.deepEqual(boundsOf("BLD_TEST"), { min: [95, 0, -65], max: [105, 20, -35] });
  assert.equal(boundsOf("BLD_MISSING"), null);
  assert.ok(Math.abs(groundAt(50, 50) - 12) < 1e-6);
  assert.equal(groundAt(900, 900), null, "outside the terrain");
});
