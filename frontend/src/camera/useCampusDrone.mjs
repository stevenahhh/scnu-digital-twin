import { useEffect, useRef, useState } from "react";
import { useMedSiteActive } from "../medSite/medSiteView.mjs";
import { clearOrbitInertia } from "./cameraCommands.mjs";
import { createDroneRoute, DRONE_IDLE_MS } from "./droneRoute.mjs";
import { scriptedCamera } from "./scriptedCamera.mjs";
import { entranceQueue } from "../guestbook/entranceQueue.mjs";
import { flightFrames } from "./flightFrames.mjs";
import { prefersReducedMotion } from "./useFlyTo.mjs";
import { useTopDownMode } from "./useTopDownMode.js";

export function useCampusDrone(camera, available) {
  const medSite = useMedSiteActive();
  const topDown = useTopDownMode();
  const enabled = available && !medSite && !topDown.active && !camera.touring;
  const { controlsRef } = camera;
  const toggle = useRef(null);
  const [flying, setFlying] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let timer, flight;
    const pointers = new Set();
    function arm() {
      clearTimeout(timer);
      if (document.hidden || flight || pointers.size || prefersReducedMotion()) return;
      timer = setTimeout(() => {
        const modalOpen = [...document.querySelectorAll('dialog[open], [aria-modal="true"]')]
          .some(dialog => dialog.getClientRects().length && getComputedStyle(dialog).visibility !== "hidden");
        if (modalOpen || !start()) arm();
      }, DRONE_IDLE_MS);
    }
    function stop() {
      if (!flight) return;
      const { controls, frames, handle, finishScript } = flight;
      finishScript();
      flight = null;
      frames.cancel(handle);
      controls.removeEventListener("start", interrupt);
      controls.object.userData.campusFlying = false;
      controls.dispatchEvent({ type: "end" });
      setFlying(false);
      arm();
    }
    function interrupt(event) {
      if (!event.drone) stop();
    }
    function start() {
      const controls = controlsRef.current;
      const frames = flightFrames.get(controls);
      if (!controls?.object || !frames || document.hidden || scriptedCamera.isActive() || entranceQueue.current()) return false;
      clearTimeout(timer);
      clearOrbitInertia(controls);
      controls.dispatchEvent({ type: "start", flyTo: true, drone: true });
      const viewAt = createDroneRoute({
        position: controls.object.position.toArray(), target: controls.target.toArray(),
      });
      flight = { controls, frames, handle: null, finishScript: scriptedCamera.begin() };
      controls.addEventListener("start", interrupt);
      controls.object.userData.campusFlying = true;
      setFlying(true);
      let previous = performance.now(), elapsed = 0;
      function tick() {
        if (!flight || controlsRef.current !== controls) { stop(); return; }
        const now = performance.now();
        if (entranceQueue.current()) {
          previous = now;
          flight.handle = frames.request(tick);
          return;
        }
        elapsed += Math.min((now - previous) / 1000, .25);
        previous = now;
        const view = viewAt(elapsed);
        controls.target.fromArray(view.target);
        controls.object.position.fromArray(view.position);
        controls.update();
        flight.handle = frames.request(tick);
      }
      flight.handle = frames.request(tick);
      return true;
    }
    function activity(event) {
      if (event.type === "pointerdown") pointers.add(event.pointerId);
      if (event.type === "pointerup" || event.type === "pointercancel") pointers.delete(event.pointerId);
      // Hovering the stop button must leave it clickable. Drag, scroll and keyboard input take control immediately.
      if (flight && ["pointerdown", "wheel", "keydown", "click"].includes(event.type) &&
          !event.target?.closest?.('[data-qa="campus-drone"]')) stop();
      if (!flight) arm();
    }
    function visibility() {
      pointers.clear();
      if (document.hidden) stop();
      arm();
    }
    toggle.current = () => flight ? stop() : start();
    const events = ["pointermove", "pointerdown", "pointerup", "pointercancel", "wheel", "keydown", "input", "click", "scroll"];
    for (const name of events) window.addEventListener(name, activity, { capture: true, passive: true });
    document.addEventListener("visibilitychange", visibility);
    arm();
    return () => {
      stop();
      clearTimeout(timer);
      toggle.current = null;
      for (const name of events) window.removeEventListener(name, activity, true);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [controlsRef, enabled]);
  return { droneFlying: flying, toggleDrone: enabled ? () => toggle.current?.() : null };
}
