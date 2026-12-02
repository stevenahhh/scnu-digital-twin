import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// @vitest-environment happy-dom

vi.mock("../hooks/useSimulationSocket", () => ({ useSimulationSocket: () => {} }));

import { simulationStore } from "../stores/simulationStore";
import { SimulationRiskToaster } from "./SimulationRiskToaster";

const update = (simulationTime, riskEvents) => ({
  type: "simulation_update",
  simulation_time: simulationTime,
  status: "running",
  entities: [],
  risk_events: riskEvents,
  statistics: {},
});

const dangerEvent = {
  event_id: "risk_20261202_0001",
  simulation_time: 41.2,
  type: "car_pedestrian_conflict",
  risk_level: "danger",
  safety_event: "COLLISION",
  location_id: "CW_012",
  object_ids: ["car_001", "person_004"],
};

afterEach(() => {
  cleanup();
  simulationStore.reset();
});

describe("SimulationRiskToaster", () => {
  it("announces a new accident once, with its stage, place and the simulation label", () => {
    render(<SimulationRiskToaster />);
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => { simulationStore.applyMessage(update(41.2, [dangerEvent])); });
    act(() => { simulationStore.applyMessage(update(41.3, [])); });

    const toasts = screen.getAllByRole("alert");
    expect(toasts).toHaveLength(1);
    expect(toasts[0].textContent).toContain("사고 발생 · 위험 단계: 위험");
    expect(toasts[0].textContent).toContain("위치 CW_012");
    expect(toasts[0].textContent).toContain("시뮬레이션");
    expect(toasts[0].textContent).toContain("실제 사고가 아닌 교통 시뮬레이션 결과입니다.");

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not announce events that were already in the store when it mounted", () => {
    act(() => { simulationStore.applyMessage(update(41.2, [dangerEvent])); });
    render(<SimulationRiskToaster />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
