/* @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { EventDispatcher, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { remoteCommands } from "../live/remoteCommands.mjs";
import { AirshotLayer } from "./AirshotLayer.jsx";
import { IDLE_TIMEOUT_MS, airshotView } from "./airshot.mjs";
import { useIdleAirshot } from "./useIdleAirshot.mjs";

const START = { position: [1, 2, 3], target: [4, 5, 6] };

// OrbitControls as the hook touches it: a camera, a target, update() and start/end events.
function fakeControls() {
  const controls = Object.assign(new EventDispatcher(), {
    object: { position: new Vector3(...START.position), userData: {} },
    target: new Vector3(...START.target),
    update: vi.fn(),
  });
  const starts = [];
  controls.addEventListener("start", (event) => starts.push(event));
  return { controls, starts };
}

function Screen({ controls, camera, onEnter, timeoutMs }) {
  const controlsRef = useRef(controls);
  const canvasStateRef = useRef(null);
  const airshot = useIdleAirshot({ controlsRef, canvasStateRef, camera, onEnter, timeoutMs });
  return (
    <>
      <span data-testid="mode">{airshot.active ? "idle" : "live"}</span>
      <AirshotLayer airshot={airshot} />
    </>
  );
}

const view = (controls) => ({ position: controls.object.position.toArray(), target: controls.target.toArray() });
const expectView = (actual, expected) => {
  for (const key of ["position", "target"]) {
    for (const [index, value] of actual[key].entries()) expect(value).toBeCloseTo(expected[key][index], 6);
  }
};
const advance = (ms) => act(async () => { vi.advanceTimersByTime(ms); });
const mode = () => screen.getByTestId("mode").textContent;

function setup(timeoutMs) {
  const { controls, starts } = fakeControls();
  const camera = { stopTour: vi.fn() };
  const onEnter = vi.fn();
  render(<Screen controls={controls} camera={camera} onEnter={onEnter} timeoutMs={timeoutMs} />);
  return { controls, starts, camera, onEnter };
}

describe("useIdleAirshot", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("switches to the looping drone shot after five minutes without input", async () => {
    const { controls, starts, camera, onEnter } = setup();
    await advance(IDLE_TIMEOUT_MS - 1);
    expect(mode()).toBe("live");
    expectView(view(controls), START);

    await advance(1);
    expect(mode()).toBe("idle");
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(camera.stopTour).toHaveBeenCalledTimes(1);
    expect(starts.map((event) => event.airshot)).toEqual([true]);
    expectView(view(controls), airshotView(0));
    expect(controls.object.userData.campusFlying).toBe(true);

    await advance(10_000);
    const flown = view(controls);
    expect(flown.position).not.toEqual(airshotView(0).position);
    expect(flown.target).toEqual(airshotView(0).target);
    expect(screen.getByRole("button", { name: "대기 화면 끝내기" })).toBeTruthy();
  });

  it("keeps the remote command available when the campus drone owns the idle timer", async () => {
    setup(null);
    await advance(IDLE_TIMEOUT_MS * 2);
    expect(mode()).toBe("live");
    await act(async () => { remoteCommands.run({ kind: "screen.idle", args: {} }); });
    expect(mode()).toBe("idle");
  });

  it("restarts the five-minute wait on every input", async () => {
    setup();
    await advance(IDLE_TIMEOUT_MS - 1000);
    act(() => { window.dispatchEvent(new Event("pointermove")); });
    await advance(IDLE_TIMEOUT_MS - 1000);
    expect(mode()).toBe("live");
    await advance(1000);
    expect(mode()).toBe("idle");
  });

  it("enters at once on the operator's screen.idle command and leaves on one click on the map", async () => {
    const { controls } = setup();
    let result;
    await act(async () => { result = remoteCommands.run({ kind: "screen.idle", args: {} }); });
    expect(result).toEqual({ ok: true });
    expect(mode()).toBe("idle");
    await advance(5_000);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "대기 화면 끝내기" })); });
    expect(mode()).toBe("live");
    expect(screen.queryByRole("button", { name: "대기 화면 끝내기" })).toBeNull();
    expectView(view(controls), START);
    expect(controls.object.userData.campusFlying).toBe(false);

    const before = view(controls);
    await advance(1_000);
    expectView(view(controls), before);
  });

  it("hands the camera over to another camera command, then waits five minutes again", async () => {
    const { controls } = setup();
    await act(async () => { remoteCommands.run({ kind: "screen.idle", args: {} }); });
    await advance(2_000);
    const flying = view(controls);

    await act(async () => { controls.dispatchEvent({ type: "start", flyTo: true }); });
    expect(mode()).toBe("live");
    expectView(view(controls), flying);

    await advance(IDLE_TIMEOUT_MS);
    expect(mode()).toBe("idle");
  });

  it("leaves on a key press", async () => {
    const { controls } = setup();
    await act(async () => { remoteCommands.run({ kind: "screen.idle", args: {} }); });
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(mode()).toBe("live");
    expectView(view(controls), START);
  });
});
