// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { simulationStore } from "../simulation/stores/simulationStore";
import { BuildingParking } from "./BuildingParking";

function snapshot(buildings, status = "running") {
  act(() => {
    simulationStore.setConnectionStatus("연결됨");
    simulationStore.applyMessage({ type: "simulation_update", status, entities: [],
      statistics: { parking_by_building: buildings } });
  });
}

afterEach(() => {
  cleanup();
  simulationStore.reset();
  simulationStore.setConnectionStatus("연결 끊김");
});

it("shows the selected building's parked cars and empty spaces after an arrival and a departure", () => {
  render(<BuildingParking elementId="BLD_C1" />);
  for (const occupied of [1, 2, 1, 0]) {
    snapshot({BLD_C1: { occupied, capacity: 8 }, BLD_D4: { occupied: 5, capacity: 12 }});
    expect(screen.getByText(`${occupied}대`)).toBeTruthy();
    expect(screen.getByText(`${8 - occupied} / 8면`)).toBeTruthy();
    expect(screen.getByText("교통 시뮬레이션 추정")).toBeTruthy();
  }
});

it("hides without per-building parking data and distinguishes missing lots, pause and disconnection", () => {
  render(<BuildingParking elementId="BLD_C1" />);
  snapshot(undefined);
  expect(screen.queryByRole("region", { name: "건물 주차 현황" })).toBeNull();
  snapshot({});
  expect(screen.getByText("이 건물에 연결된 주차 구역이 없습니다.")).toBeTruthy();
  const lots = {BLD_C1:{occupied:3,capacity:8}};
  snapshot(lots, "paused");
  expect(screen.getByText("교통 시뮬레이션 추정 · 일시정지")).toBeTruthy();
  act(() => simulationStore.setConnectionStatus("재연결 중"));
  expect(screen.queryByText("3대")).toBeNull();
  snapshot(lots, "stopped");
  expect(screen.queryByText("3대")).toBeNull();
  expect(screen.getByText("교통 시뮬레이션이 정지되어 있습니다.")).toBeTruthy();
});

it("resolves a model label to the canonical building in the simulation snapshot", () => {
  snapshot({BLD_E2:{occupied:7, capacity:13}});
  render(<BuildingParking elementId="BLD_SCNU_E2" />);
  expect(screen.getByText("7대")).toBeTruthy();
  expect(screen.getByText("6 / 13면")).toBeTruthy();
});

it("reports availability only for bays that vehicles can enter", () => {
  render(<BuildingParking elementId="BLD_C1" />);
  snapshot({ BLD_C1: { occupied: 2, connected_capacity: 6, capacity: 29 } });
  expect(screen.getByText("4 / 6면")).toBeTruthy();
  expect(screen.getByText("29면")).toBeTruthy();
  snapshot({ BLD_C1: { occupied: 0, connected_capacity: 0, capacity: 29 } });
  expect(screen.getByText(/진출입 경로 미연결/)).toBeTruthy();
  expect(screen.queryByText("0대")).toBeNull();
});
