// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EventDispatcher, PerspectiveCamera, Vector3 } from "three";
import { flightFrames } from "./flightFrames.mjs";
import { useCampusDrone } from "./useCampusDrone.mjs";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function setup(reducedMotion = false) {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  const controls = Object.assign(new EventDispatcher(), {
    object: new PerspectiveCamera(), target: new Vector3(), update() {},
  });
  controls.object.position.set(0, 260, 260);
  flightFrames.set(controls, { request: callback => callback, cancel: vi.fn() });
  const camera = { controlsRef: { current: controls } };
  return renderHook(({ available }) => useCampusDrone(camera, available), { initialProps: { available: true } });
}

it("waits a full idle minute after input, then releases the camera on a wheel gesture", () => {
  const { result } = setup();
  act(() => vi.advanceTimersByTime(59000));
  act(() => window.dispatchEvent(new Event("pointermove")));
  act(() => vi.advanceTimersByTime(59999));
  expect(result.current.droneFlying).toBe(false);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.droneFlying).toBe(true);
  act(() => window.dispatchEvent(new Event("wheel")));
  expect(result.current.droneFlying).toBe(false);
});

it("keeps automatic motion off for reduced motion, and allows a manual flight", () => {
  const { result, rerender } = setup(true);
  act(() => vi.advanceTimersByTime(120000));
  expect(result.current.droneFlying).toBe(false);
  act(() => result.current.toggleDrone());
  expect(result.current.droneFlying).toBe(true);
  rerender({ available: false });
  expect(result.current.droneFlying).toBe(false);
  expect(result.current.toggleDrone).toBeNull();
});
