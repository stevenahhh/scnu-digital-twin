"""A single, reserved rear-end demonstration on an open campus road each three simulation minutes."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import AbstractSet, Final, Protocol

try:
    from .mobility_graph import GraphEdge, MobilityGraph
    from .polygon_index import PolygonIndex, sample_line
except ImportError:  # Also supports uvicorn main:app inside simulation/.
    from mobility_graph import GraphEdge, MobilityGraph
    from polygon_index import PolygonIndex, sample_line


INTERVAL: Final = 180.0
APPROACH: Final = 6.0
HOLD: Final = 12.0
CLEAR: Final = 18.0
CAR_LENGTH: Final = 4.5
CAR_WIDTH: Final = 1.8
RESERVED_LENGTH: Final = 25.0
RESERVED_WIDTH: Final = 2.8


class Occupancy(Protocol):
    def allows(self, entity: dict, x: float, z: float, heading: float, *, spawn: bool = False) -> bool: ...
    def reserve(self, entity: dict, x: float, z: float, heading: float, *, spawn: bool = False) -> None: ...


@dataclass(frozen=True, slots=True)
class IncidentLane:
    edge_id: str
    road_id: str
    x: float
    z: float
    dx: float
    dz: float

    @property
    def heading(self) -> float:
        return math.degrees(math.atan2(self.dx, self.dz)) % 360

    def point(self, along: float, across: float = 0) -> tuple[float, float]:
        return self.x + self.dx * along - self.dz * across, self.z + self.dz * along + self.dx * across

    def reservation(self) -> dict:
        return {
            "id": "scheduled_incident_corridor", "type": "car", "active": True, "visible": True,
            "x": self.x, "z": self.z, "heading": self.heading,
            "dimensions": {"shape": "oriented_box", "length": RESERVED_LENGTH, "width": RESERVED_WIDTH},
        }


def _lane_on_edge(edge: GraphEdge, graph: MobilityGraph, surface: PolygonIndex | None) -> IncidentLane | None:
    if "car" not in edge.allowed_types or not edge.road_ids or edge.length < RESERVED_LENGTH + 2:
        return None
    samples = sample_line(edge.points, 1)
    offset = graph.lateral_offset("car", edge.kind, edge.derived, edge.width_m, edge.lanes, edge.lane_offset_cap_m)
    for i in range(13, len(samples) - 13, 8):
        x, z = samples[i]
        ax, az = samples[i - 13]
        bx, bz = samples[i + 13]
        span = math.hypot(bx - ax, bz - az)
        if span < 25.8:  # No bends, junction endpoints or changes of lane during the demonstration.
            continue
        dx, dz = (bx - ax) / span, (bz - az) / span
        lane = IncidentLane(edge.edge_id, edge.road_ids[0], x - dz * offset, z + dx * offset, dx, dz)
        # Cover the complete occupied strip, including both bumpers through departure.
        if surface is None or all(
            surface.classify(*lane.point(along / 2, side)) == "road"
            for along in range(-25, 26) for side in (-RESERVED_WIDTH / 2, 0, RESERVED_WIDTH / 2)
        ):
            return lane
    return None


class ScheduledTrafficIncident:
    def __init__(self, graph: MobilityGraph, surface: PolygonIndex | None) -> None:
        self.graph = graph
        self.surface = surface
        roads = [edge for edge in graph.edges.values() if "car" in edge.allowed_types and edge.length >= RESERVED_LENGTH + 2]
        buildings = [graph.nodes[poi["node_id"]] for poi in graph.pois.values() if poi.get("kind") == "building"]
        cx = sum(node["x"] for node in buildings) / max(1, len(buildings))
        cz = sum(node["z"] for node in buildings) / max(1, len(buildings))
        self._roads = sorted(roads, key=lambda edge: (edge.points[0][0] - cx)**2 + (edge.points[0][1] - cz)**2)
        self._tested: dict[str, IncidentLane | None] = {}
        self.reset(0)

    def reset(self, now: float = 0) -> None:
        self._due = (math.floor(now / INTERVAL) + 1) * INTERVAL
        self._now = now
        self._lane: IncidentLane | None = None
        self._reported = False

    @property
    def reservations(self) -> list[dict]:
        return [self._lane.reservation()] if self._lane else []

    def _select(self, occupancy: Occupancy, blocked: AbstractSet[str]) -> IncidentLane | None:
        offset = int(self._due / INTERVAL) - 1
        for index in range(len(self._roads)):
            edge = self._roads[(offset + index) % len(self._roads)]
            if edge.edge_id in blocked:
                continue
            if edge.edge_id not in self._tested:
                self._tested[edge.edge_id] = _lane_on_edge(edge, self.graph, self.surface)
            lane = self._tested[edge.edge_id]
            if lane is not None and occupancy.allows(lane.reservation(), lane.x, lane.z, lane.heading, spawn=True):
                return lane
        return None

    def advance(self, now: float, car_count: int, blocked_edges: AbstractSet[str], occupancy: Occupancy, enabled: bool = True) -> dict | None:
        """Reserve the entire swept strip before ordinary spawn/movement; emit only on first contact."""
        self._now = now
        if now >= self._due + CLEAR or not enabled or car_count < 2:
            self.reset(now)
        if not enabled or car_count < 2 or now < self._due - APPROACH:
            return None
        if self._lane is not None and self._lane.edge_id in blocked_edges:
            self.reset(now)
            return None
        if self._lane is None:
            if now > self._due:
                # No free strip this round: do not create a late impact or queue a second pair.
                self.reset(now)
                return None
            self._lane = self._select(occupancy, blocked_edges)
        lane = self._lane
        if lane is None:
            return None
        occupancy.reserve(lane.reservation(), lane.x, lane.z, lane.heading, spawn=True)
        if now < self._due or self._reported or now >= self._due + HOLD:
            return None
        self._reported = True
        return {
            "event_id": self._event_id, "simulation_time": self._due, "scheduled": True,
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "type": "car_car", "object_ids": self._car_ids, "location_id": lane.road_id,
            "safety_event": "COLLISION", "interaction_state": "CONFLICT", "risk_level": "danger",
            "risk_score": 100, "ttc": 0.0, "minimum_clearance": 0.0, "distance": CAR_LENGTH,
            "minimum_distance": CAR_LENGTH, "relative_speed": 1.25, "pet": None,
            "description": "차량 두 대의 모의 접촉 사고",
        }

    @property
    def _event_id(self) -> str:
        return f"scheduled_collision_{int(self._due)}"

    @property
    def _car_ids(self) -> list[str]:
        return [f"{self._event_id}_front", f"{self._event_id}_rear"]

    def snapshot(self) -> dict | None:
        lane = self._lane
        if lane is None:
            return None
        t = self._now - self._due
        # The two bumpers meet at t=0. After holding, the lead vehicle clears first.
        lead = CAR_LENGTH / 2 - 5.25 * (max(-t - 2, 0) / 4) ** 2 + 6 * (max(t - HOLD, 0) / 6) ** 2
        rear = -CAR_LENGTH / 2 + 1.25 * min(0, t) + 4 * (max(t - HOLD - 2, 0) / 4) ** 2
        cars = []
        for car_id, along in zip(self._car_ids, (lead, rear)):
            x, z = lane.point(along)
            cars.append({"id": car_id, "type": "car", "x": x, "z": z, "heading": lane.heading,
                         "dimensions": {"length": CAR_LENGTH, "width": CAR_WIDTH}})
        return {"event_id": self._event_id, "road_id": lane.road_id, "vehicles": cars, "contact_time": self._due,
                "opacity": min(1.0, max(0.0, t + APPROACH), max(0.0, CLEAR - t)),
                "phase": "approach" if t < 0 else "contact" if t <= HOLD else "clearing"}
