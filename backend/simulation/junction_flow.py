"""Keep road users outside conflicting turns until the intersection clears."""
from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

try:
    from .clearance import Footprint
    from .mobility_graph import GraphPath, MobilityGraph
    from .parking import CampusParking
except ImportError:
    from clearance import Footprint
    from mobility_graph import GraphPath, MobilityGraph
    from parking import CampusParking


STATION_M = 2.0
LOOKAHEAD_M = 24.0
STOP_MARGIN_M = 1.5
FOLLOWING_COS = math.cos(math.radians(32))
Plan = list[tuple[float, Footprint]]


@dataclass
class Approach:
    path: GraphPath
    stations: dict[int, tuple[float, float, float]] = field(default_factory=dict)
    origin: tuple[float, ...] = ()
    plan: Plan = field(default_factory=list)
    entered_at: float | None = None


class JunctionFlow:
    """Hold the same right of way until the vehicles' conflicting routes separate."""

    def __init__(self) -> None:
        self._owners: dict[tuple[str, str], str] = {}
        self._approaches: dict[str, Approach] = {}
        self._interlocked: dict[str, str] = {}
        self._stopped_since: dict[str, tuple[str, float]] = {}
        self._retreats: dict[str, tuple[str, float, str, float]] = {}
        self._attempted: set[tuple[str, str]] = set()

    def _plan(self, graph: MobilityGraph, parking: CampusParking, agent: dict, path: GraphPath) -> Plan:
        aid, kind = agent["id"], agent["type"]
        approach = self._approaches.get(aid)
        if approach is None or approach.path is not path:
            approach = self._approaches[aid] = Approach(path)
        start = agent["route_distance"]
        origin = (start, agent["x"], agent["z"], agent["heading"])
        if approach.origin == origin:
            return approach.plan
        first = math.floor(start / STATION_M) + 1
        last = min(math.ceil(path.total_length / STATION_M), first + int(LOOKAHEAD_M / STATION_M))
        samples = approach.stations
        for i in tuple(samples):
            if i < first or i > last:
                del samples[i]
        plan = [(start, Footprint.sweep(agent, *origin[1:], True))]
        previous = agent
        length = agent["dimensions"].get("length", 0.) if kind == "car" else 0.
        for i in range(first, last + 1):
            distance = min(i * STATION_M, path.total_length)
            if i not in samples:
                x, z, heading, segment = graph.pose(path, distance, kind, length)
                if kind == "car":
                    x, z, heading = parking.maneuver_pose(path, distance, x, z, heading, segment)
                samples[i] = (x, z, heading)
            x, z, heading = samples[i]
            sweep = Footprint.sweep(previous, x, z, heading, False)
            plan.append((max(start, (i - 1) * STATION_M), sweep))
            previous = {"x": x, "z": z, "heading": heading, "dimensions": agent["dimensions"]}
        approach.origin, approach.plan = origin, plan
        return plan

    def _limits(self, vehicles: Sequence[dict], plans: dict[str, Plan]) -> dict[str, float]:
        occupied = defaultdict(list)
        starts = {agent["id"]: agent["route_distance"] for agent in vehicles}
        speeds = {agent["id"]: agent.get("speed", 0.) for agent in vehicles}
        self._interlocked.clear()
        conflicts: dict[tuple[str, str], tuple[float, float]] = {}
        # A stopped vehicle's body ends the usable approach. A queue behind
        # that body cannot claim an intersection on the far side of it.
        standing = defaultdict(list)
        for aid, plan in plans.items():
            if speeds[aid] < .5:
                for cell in plan[0][1].cells():
                    standing[cell].append((aid, plan[0][1]))
        for aid in sorted(plans):
            approach = plans[aid]
            for index, (_, body) in enumerate(approach[1:], 1):
                if any(other != aid and body.overlaps(parked)
                       for cell in body.cells() for other, parked in standing.get(cell, ())):
                    approach = approach[:index + 1]
                    break
            for distance, footprint in approach:
                for cell in footprint.cells():
                    for other, other_distance, other_body in occupied[cell]:
                        # The following controller handles vehicles sharing a lane.
                        direction = footprint.sin * other_body.sin + footprint.cos * other_body.cos
                        if direction >= FOLLOWING_COS or not footprint.overlaps(other_body):
                            continue
                        key = other, aid
                        prior = conflicts.get(key, (math.inf, math.inf))
                        conflicts[key] = min(prior[0], other_distance), min(prior[1], distance)
            for distance, body in approach:
                for cell in body.cells():
                    occupied[cell].append((aid, distance, body))
        priorities = []
        for pair, entries in conflicts.items():
            a, b = pair
            da, db = entries[0] - starts[a], entries[1] - starts[b]
            owner = self._owners.get(pair)
            if owner is None:
                owner = a if da <= db else b
            waiting = b if owner == a else a
            # The waiting driver can already be inside the incumbent's turn,
            # particularly when a through lane meets a parking aisle. Let that
            # driver clear the box if its own exit avoids the incumbent's body.
            incumbent, waiting_plan = plans[owner], plans[waiting]
            clear_exit = (min(da, db) < 4
                          and any(body.overlaps(waiting_plan[0][1]) for _, body in incumbent[1:3])
                          and len(waiting_plan) > 1
                          and not any(body.overlaps(incumbent[0][1]) for _, body in waiting_plan[1:5]))
            if clear_exit:
                owner = waiting
            priorities.append((not clear_exit, min(da, db), pair, owner, entries))
        owners, limits = {}, {}
        following = defaultdict(set)
        # Establish physical exits first, then the closest conflicting turns.
        # Pairwise arrival order alone can make a -> b -> c -> a at a junction.
        for _, _, pair, owner, entries in sorted(priorities):
            a, b = pair
            loser = b if owner == a else a
            pending, visited = [loser], set()
            while pending:
                current = pending.pop()
                if current == owner:
                    owner, loser = loser, owner
                    break
                if current not in visited:
                    visited.add(current)
                    pending.extend(following[current])
            following[owner].add(loser)
            owners[pair] = owner
            entry = entries[0] if loser == a else entries[1]
            if (speeds[a] < .12 and speeds[b] < .12 and min(entries[0]-starts[a], entries[1]-starts[b]) < 2
                    and any(body.overlaps(plans[b][0][1]) for _, body in plans[a][1:3])
                    and any(body.overlaps(plans[a][0][1]) for _, body in plans[b][1:3])):
                self._interlocked.setdefault(loser, owner)
            limit = max(starts[loser], entry - STOP_MARGIN_M)
            limits[loser] = min(limits.get(loser, math.inf), limit)
        self._owners = owners
        return limits

    def retreat_target(self, agent: dict, now: float, dt: float) -> float | None:
        """One short reverse on the same road after a confirmed reciprocal standstill."""
        aid, distance = agent["id"], agent["route_distance"]
        if aid not in self._retreats:
            opponent = self._interlocked.get(aid)
            if opponent is None:
                self._stopped_since.pop(aid, None)
                return None
            pair = tuple(sorted((aid, opponent)))
            if pair in self._attempted:
                return None
            last = self._stopped_since.get(aid)
            if last is None or last[0] != opponent:
                self._stopped_since[aid] = (opponent, now)
                return None
            if now - last[1] < 4:
                return None
            approach = self._approaches[aid]
            path = approach.path
            segment = agent["current_segment"]
            while segment and path.segment_edge_ids[segment - 1] == agent["current_edge"]:
                segment -= 1
            floor = max(distance - 7, path.cumulative_lengths[segment],
                        distance if approach.entered_at is None else approach.entered_at)
            self._attempted.add(pair)
            self._retreats[aid] = (agent["current_edge"], floor, path.path_id, now + 12)
        edge, floor, path_id, deadline = self._retreats[aid]
        if (agent["current_edge"] != edge or self._approaches[aid].path.path_id != path_id
                or distance <= floor + .02 or now > deadline):
            del self._retreats[aid]
            return None
        return max(floor, distance - .75 * dt)

    def update(self, graph: MobilityGraph, parking: CampusParking, moving: Sequence[dict],
               paths: dict[str, GraphPath]) -> dict[str, float]:
        """Return absolute maximum route distances for yielding vehicles this tick."""
        vehicles = [agent for agent in moving if agent["type"] in {"car", "scooter"}]
        plans = {a["id"]: self._plan(graph, parking, a, paths[a["id"]]) for a in vehicles}
        positions = {a["id"]: (a["x"], a["z"]) for a in vehicles}
        self._attempted = {(a, b) for a, b in self._attempted if a in positions and b in positions
                           and math.dist(positions[a], positions[b]) < LOOKAHEAD_M + 8}
        for a in vehicles:
            if self._approaches[a["id"]].entered_at is None:
                self._approaches[a["id"]].entered_at = a["route_distance"]
        self._approaches = {aid: value for aid, value in self._approaches.items() if aid in plans}
        self._retreats = {aid: value for aid, value in self._retreats.items() if aid in plans}
        self._stopped_since = {aid: value for aid, value in self._stopped_since.items() if aid in plans}
        return self._limits(vehicles, plans)

    def admits(self, graph: MobilityGraph, parking: CampusParking, candidate: dict,
               path: GraphPath, residents: Iterable[dict], paths: dict[str, GraphPath]) -> bool:
        """Keep new vehicles out of occupied turns and allow an existing queue to leave."""
        if candidate["type"] not in {"car", "scooter"}:
            return True
        nearby = [a for a in residents if a["id"] != candidate["id"]
                  and a.get("visible") and a.get("trip_status") == "MOVING"
                  and a["type"] in {"car", "scooter"}
                  and math.hypot(a["x"] - candidate["x"], a["z"] - candidate["z"]) < 18]
        if not nearby:
            return True
        arriving = self._plan(graph, parking, candidate, path)[:6]
        for other in nearby:
            outgoing = self._plan(graph, parking, other, paths[other["id"]])[:6]
            if (any(body.overlaps(arriving[0][1]) for _, body in outgoing)
                    or any(body.overlaps(outgoing[0][1]) for _, body in arriving)):
                return False
        return True
