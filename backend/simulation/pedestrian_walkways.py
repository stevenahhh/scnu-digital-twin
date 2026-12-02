"""Sidewalk-only pedestrian trips and swept-body containment in simulation metres."""

from __future__ import annotations

import json
import math
import random
from collections import defaultdict
from dataclasses import replace
from pathlib import Path
from typing import AbstractSet

try:
    from .mobility_graph import GraphEdge, GraphPath, MobilityGraph, Point, RouteStep
    from .polygon_index import PolygonIndex
    from .pedestrian_surface import SidewalkSurface, point_segment_distance_sq
except ImportError:
    from mobility_graph import GraphEdge, GraphPath, MobilityGraph, Point, RouteStep
    from polygon_index import PolygonIndex
    from pedestrian_surface import SidewalkSurface, point_segment_distance_sq

STOP_PREFIX = "WALK_STOP_"


class NoOpenSidewalk(LookupError):
    """No open connected sidewalk is available for this departure."""


class PedestrianWalkways(SidewalkSurface):
    def __init__(
        self, graph: MobilityGraph, surface: PolygonIndex, data_dir: Path
    ) -> None:
        file = data_dir / "pedestrian_worksites.json"
        sites = (
            json.loads(file.read_text(encoding="utf-8"))["sites"]
            if file.exists()
            else []
        )
        excluded = [
            {"id": s["building"], "class": "worksite", "rings": [s["ring"]]}
            for s in sites
        ]
        buildings = data_dir / "pedestrian_buildings.json"
        if buildings.exists():
            excluded.extend(
                {"class": "building", **p}
                for p in json.loads(buildings.read_text(encoding="utf-8"))["polygons"]
            )
        super().__init__(surface, excluded)
        self.graph = graph
        self.lanes: dict[str, tuple[Point, ...]] = {}
        graph.pedestrian_walkways = self
        self.safe: set[str] = set()
        self.adjacency: dict[str, list[tuple[str, GraphEdge, bool]]] = defaultdict(list)
        for edge in list(graph.edges.values()):
            if (
                edge.kind != "sidewalk"
                or "person" not in edge.allowed_types
                or edge.derived
                or edge.estimated
            ):
                continue
            for part in self._safe_parts(edge):
                graph.edges[part.edge_id] = part
                self.safe.add(part.edge_id)
                self.adjacency[part.source].append((part.target, part, False))
                if any(
                    e.edge_id == edge.edge_id and reverse
                    for _, e, reverse in graph.adjacency[edge.target]
                ):
                    self.adjacency[part.target].append((part.source, part, True))
        self.stops = {
            node
            for key in self.safe
            for node in (graph.edges[key].source, graph.edges[key].target)
        }
        for node in self.stops:
            stop = STOP_PREFIX + node
            graph.pois[stop] = {
                "poi_id": stop,
                "node_id": node,
                "kind": "sidewalk_stop",
                "category": "gate",
                "name": "인도 경유지",
                "allowed_types": ["person"],
                "external": False,
            }
        self._associate_roads()

    def _safe_parts(self, edge: GraphEdge):
        """Preserve the usable stretches of a long walk ending on a kerb or split by a fence."""
        if edge.length < 0.5 or edge.source == edge.target:
            return
        if all(self.allows_move(*a, *b) for a, b in zip(edge.points, edge.points[1:])):
            yield edge
            return
        runs: list[list[Point]] = []
        run: list[Point] = []
        for a, b in zip(edge.points, edge.points[1:]):
            count = (
                1 if self.allows_move(*a, *b) else max(1, math.ceil(math.dist(a, b)))
            )
            start = a
            for i in range(1, count + 1):
                end = (
                    b
                    if i == count
                    else (
                        a[0] + (b[0] - a[0]) * i / count,
                        a[1] + (b[1] - a[1]) * i / count,
                    )
                )
                if self.allows_move(*start, *end):
                    if not run:
                        run = [start]
                    run.append(end)
                elif run:
                    runs.append(run)
                    run = []
                start = end
        if run:
            runs.append(run)
        for i, points in enumerate(runs):
            length = sum(math.dist(a, b) for a, b in zip(points, points[1:]))
            if length < 4:
                continue
            key = f"{edge.edge_id}_WALK_{i}"
            endpoints = []
            for node, point, old_point, suffix in [
                (edge.source, points[0], edge.points[0], "A"),
                (edge.target, points[-1], edge.points[-1], "B"),
            ]:
                if point != old_point:
                    node = key + "_" + suffix
                    self.graph.nodes[node] = {
                        "id": node,
                        "x": point[0],
                        "z": point[1],
                        "kind": "sidewalk",
                    }
                endpoints.append(node)
            yield replace(
                edge,
                edge_id=key,
                source=endpoints[0],
                target=endpoints[1],
                points=tuple(points),
                length=length,
                allowed_types=("person",),
                sidewalk_section=True,
            )

    def _associate_roads(self) -> None:
        # Sidewalk edges usually carry SW_* only. An all-access closure also closes
        # its adjacent pedestrian strip, but a vehicles-only closure leaves it open.
        roads = [
            (e, a, b)
            for e in self.graph.edges.values()
            if "car" in e.allowed_types and any(r.startswith("RD_") for r in e.road_ids)
            for a, b in zip(e.points, e.points[1:])
        ]
        for key in sorted(self.safe):
            e = self.graph.edges[key]
            if any(r.startswith("RD_") for r in e.road_ids):
                continue
            a, b = max(zip(e.points, e.points[1:]), key=lambda pair: math.dist(*pair))
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            near = min(
                roads,
                key=lambda item: point_segment_distance_sq(mid, item[1], item[2]),
                default=None,
            )
            if near and point_segment_distance_sq(mid, near[1], near[2]) < 20**2:
                road = next(r for r in near[0].road_ids if r.startswith("RD_"))
                self.graph.edges[key] = replace(e, road_ids=(road, *e.road_ids))

    def _reachable(
        self, start: str, blocked: AbstractSet[str]
    ) -> dict[str, tuple[str, RouteStep] | None]:
        previous: dict[str, tuple[str, RouteStep] | None] = {start: None}
        queue = [start]
        for node in queue:
            for neighbor, edge, reverse in self.adjacency[node]:
                if (
                    neighbor in previous
                    or edge.edge_id not in self.safe
                    or edge.edge_id in blocked
                ):
                    continue
                previous[neighbor] = (
                    node,
                    RouteStep(node, neighbor, self.graph.edges[edge.edge_id], reverse),
                )
                queue.append(neighbor)
        return previous

    def path(
        self,
        origin: str,
        destination: str,
        rng: random.Random,
        blocked: AbstractSet[str],
        continuing: bool,
    ) -> GraphPath:
        """Choose two physically connected sidewalk stops. An OD demand point biases initial placement."""
        if not self.safe:
            raise NoOpenSidewalk(origin)
        start = self.graph.anchor_node(origin, "person")
        if not continuing or start not in self.stops:
            choices = [self.graph.edges[key] for key in sorted(self.safe - blocked)]
            if not choices:
                raise NoOpenSidewalk(origin)
            px, pz = self.graph.nodes[start]["x"], self.graph.nodes[start]["z"]
            edge = rng.choices(
                choices,
                weights=[
                    e.length / (1 + math.dist((px, pz), e.points[0]) / 100)
                    for e in choices
                ],
            )[0]
            start = rng.choice((edge.source, edge.target))
        previous = self._reachable(start, blocked)
        goals = list(previous.keys())[1:]
        if not goals:
            raise NoOpenSidewalk(origin)
        desired = self.graph.anchor_node(destination, "person")
        start_point = (self.graph.nodes[start]["x"], self.graph.nodes[start]["z"])
        weights = [
            math.dist(start_point, (self.graph.nodes[n]["x"], self.graph.nodes[n]["z"]))
            for n in goals
        ]
        goal = desired if desired in goals else rng.choices(goals, weights=weights)[0]
        steps = []
        cursor = goal
        while previous[cursor] is not None:
            cursor, step = previous[cursor]
            steps.append(step)
        start_poi = origin if continuing else STOP_PREFIX + start
        return self.register_lane(
            self.graph.build_path(
                (start_poi, STOP_PREFIX + goal), "person", start, list(reversed(steps))
            )
        )

    def register_lane(self, path: GraphPath) -> GraphPath:
        """Cache a continuous keep-right line, tapering its offset where a sidewalk narrows."""
        if path.path_id in self.lanes:
            return path
        points = list(path.points)
        normals = [
            ((b[1] - a[1]) / length, (a[0] - b[0]) / length) if length else (0.0, 0.0)
            for a, b, length in zip(points, points[1:], path.segment_lengths)
        ]
        offsets = []
        for i in range(len(points)):
            ax, az = normals[max(0, i - 1)]
            bx, bz = normals[min(i, len(normals) - 1)]
            offsets.append((0.34 * (ax + bx), 0.34 * (az + bz)))
        weights = [1.0] * len(points)

        def position(i: int) -> Point:
            x, z = points[i]
            return x + offsets[i][0] * weights[i], z + offsets[i][1] * weights[i]

        # Reducing a vertex affects both its segments: repeat until the complete
        # polyline fits. The original verified centreline is always the lower bound.
        while True:
            failed = {
                v
                for i in range(len(points) - 1)
                if not self.allows_move(*position(i), *position(i + 1))
                for v in (i, i + 1)
            }
            if not failed:
                break
            if not any(weights[i] > 0 for i in failed):
                raise NoOpenSidewalk(path.origin)
            for i in failed:
                weights[i] = max(0.0, weights[i] - 0.25)
        self.lanes[path.path_id] = tuple(position(i) for i in range(len(points)))
        return path
