"""Meter departures before single-file corridors and their turning areas fill up."""
from __future__ import annotations

from collections import Counter, defaultdict, deque
from dataclasses import dataclass

try:
    from .mobility_graph import GraphPath, MobilityGraph
except ImportError:
    from mobility_graph import GraphPath, MobilityGraph


@dataclass(frozen=True, slots=True)
class Passage:
    key: str
    direction: tuple[str, str]
    clear_at: float


class RoadAdmission:
    """Opposing journeys wait at their origin. Followers may share the same passage."""

    def __init__(self, graph: MobilityGraph):
        self.graph = graph
        self.held: dict[str, deque[Passage]] = {}
        self.users: dict[str, Counter] = defaultdict(Counter)
        self.plans: dict[str, tuple[GraphPath, list[Passage]]] = {}

    def _passages(self, path: GraphPath) -> list[Passage]:
        steps = self.graph.path_steps(path)
        ends = self.graph.edge_end_distances(path)
        narrow = [
            "car" in step.edge.allowed_types and (
                step.edge.kind in {"vehicle_gate", "parking_connection"}
                or (step.edge.width_m or 0) < 5.5
                or (step.edge.lane_offset_cap_m is not None and step.edge.lane_offset_cap_m < 1.1)
            ) for step in steps
        ]
        plan = []
        for i, step in enumerate(steps):
            if narrow[i]:
                edge = step.edge
                key = edge.edge_id
                direction = (step.source, step.target)
                if key.startswith("BAY_LINK/"):
                    # Different access nodes can still feed the same painted
                    # lot. Let one parking manoeuvre clear its aisle at a time.
                    lot = key.split("/", 2)[1]
                    key = "aisle:" + lot
                    direction = (edge.edge_id, "out" if step.reverse else "in")
                plan.append(Passage(key, direction, ends[i] + 3.5))
            if i+1 < len(steps) and (narrow[i] or narrow[i+1]):
                plan.append(Passage("turn:" + step.target, (step.source, steps[i+1].target), ends[i] + 6.0))
        return sorted(plan, key=lambda item: item.clear_at)

    def admit(self, agent: dict, path: GraphPath, distance: float, *, rerouted: bool = False) -> bool:
        if agent["type"] not in {"car", "scooter"}:
            return True
        aid = agent["id"]
        saved = self.plans.get(aid)
        if saved is None or saved[0] is not path:
            self.plans[aid] = (path, self._passages(path))
        passages = [p for p in self.plans[aid][1] if p.clear_at > distance]
        if not rerouted and any(
            (users := self.users.get(p.key)) and (len(users) > 1 or p.direction not in users)
            for p in passages
        ):
            return False
        self.advance(aid, float("inf"))
        self.held[aid] = deque(passages)
        for passage in passages:
            self.users[passage.key][passage.direction] += 1
        return True

    def advance(self, aid: str, distance: float) -> None:
        held = self.held.get(aid)
        while held and held[0].clear_at <= distance:
            passage = held.popleft()
            counts = self.users[passage.key]
            counts[passage.direction] -= 1
            if not counts[passage.direction]:
                del counts[passage.direction]
            if not counts:
                del self.users[passage.key]

    def finish(self, aid: str) -> None:
        self.advance(aid, float("inf"))
        self.held.pop(aid, None)
        self.plans.pop(aid, None)
