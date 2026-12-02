from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass
from typing import AbstractSet, Dict, Iterable, List, Optional, Sequence, Tuple

try:
    from .mobility_graph import MobilityGraph, RouteStep
except ImportError:
    from mobility_graph import MobilityGraph, RouteStep


Point = Tuple[float, float]
# Building-to-building guidance shows one route whatever the mode, over every link a person or a car may use.
SOURCE_TYPES = frozenset({"person", "car"})
GUIDE_TYPE = "guide"
# The generated network leaves junctions unjoined: link ends a metre or two apart, and paths that stop short of the
# road they meet without splitting it. Ends within JOIN_M become one junction; an end within T_JOIN_M of another link's
# interior splits that link there and joins it (both distances estimated from the network's gaps).
JOIN_M = 2.5
T_JOIN_M = 5.0
CELL_M = 10.0


@dataclass(frozen=True)
class GuidePiece:
    # source link this piece was cut from, None for a junction connector
    source_edge: Optional[str]


def _cell(point: Point) -> Tuple[int, int]:
    return math.floor(point[0] / CELL_M), math.floor(point[1] / CELL_M)


def _project(point: Point, a: Point, b: Point) -> Tuple[float, Point, float]:
    dx, dz = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dz * dz
    t = 0.0 if length2 < 1e-12 else ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / length2
    foot = (a[0] + dx * t, a[1] + dz * t)
    return t, foot, math.dist(point, foot)


class GuideNetwork:
    """Undirected, junction-joined copy of the transport network for route display (MobilityGraph does the search)."""

    def __init__(self, graph: MobilityGraph, pieces: Dict[str, GuidePiece]) -> None:
        self.graph = graph
        self.edges = pieces

    def snap(self, x: float, z: float) -> Tuple[str, float]:
        node_id = min(self.graph.nodes, key=lambda key: math.hypot(self.graph.nodes[key]["x"] - x, self.graph.nodes[key]["z"] - z))
        node = self.graph.nodes[node_id]
        return node_id, math.hypot(node["x"] - x, node["z"] - z)

    def closed(self, source_edges: AbstractSet[str]) -> frozenset:
        return frozenset(edge_id for edge_id, piece in self.edges.items() if piece.source_edge in source_edges)

    def route(self, start: Point, end: Point, closed_sources: AbstractSet[str] = frozenset()) -> Optional[List[RouteStep]]:
        origin, destination = self.snap(*start)[0], self.snap(*end)[0]
        if origin == destination:
            return []
        return self.graph.find_route(origin, destination, GUIDE_TYPE, blocked_edges=self.closed(closed_sources))


class _Junctions:
    def __init__(self) -> None:
        self.points: List[Point] = []
        self.cells: Dict[Tuple[int, int], List[int]] = defaultdict(list)

    def of(self, point: Point) -> int:
        cx, cz = _cell(point)
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for index in self.cells.get((cx + dx, cz + dz), ()):
                    if math.dist(self.points[index], point) <= JOIN_M:
                        return index
        self.points.append(point)
        self.cells[(cx, cz)].append(len(self.points) - 1)
        return len(self.points) - 1


def _cuts(lines: Sequence[Tuple[str, List[Point]]]) -> Tuple[Dict[int, List[Tuple[int, float, Point]]], List[Tuple[Point, Point]]]:
    grid: Dict[Tuple[int, int], List[Tuple[int, int]]] = defaultdict(list)
    for line_index, (_, points) in enumerate(lines):
        for segment, (a, b) in enumerate(zip(points, points[1:])):
            low = _cell((min(a[0], b[0]) - T_JOIN_M, min(a[1], b[1]) - T_JOIN_M))
            high = _cell((max(a[0], b[0]) + T_JOIN_M, max(a[1], b[1]) + T_JOIN_M))
            for cx in range(low[0], high[0] + 1):
                for cz in range(low[1], high[1] + 1):
                    grid[(cx, cz)].append((line_index, segment))
    cuts: Dict[int, List[Tuple[int, float, Point]]] = defaultdict(list)
    links: List[Tuple[Point, Point]] = []
    for line_index, (_, points) in enumerate(lines):
        for end in (points[0], points[-1]):
            best = None
            for other, segment in grid.get(_cell(end), ()):
                if other == line_index:
                    continue
                other_points = lines[other][1]
                t, foot, distance = _project(end, other_points[segment], other_points[segment + 1])
                if 0.02 < t < 0.98 and distance <= T_JOIN_M and (best is None or distance < best[0]):
                    best = (distance, other, segment, t, foot)
            if best is not None:
                cuts[best[1]].append((best[2], best[3], best[4]))
                links.append((end, best[4]))
    return cuts, links


def _pieces(points: List[Point], cuts: Iterable[Tuple[int, float, Point]]) -> List[List[Point]]:
    ordered = sorted(cuts)
    pieces, current, index = [], [points[0]], 0
    for segment in range(len(points) - 1):
        while index < len(ordered) and ordered[index][0] == segment:
            current.append(ordered[index][2])
            pieces.append(current)
            current = [ordered[index][2]]
            index += 1
        current.append(points[segment + 1])
    pieces.append(current)
    return pieces


def build_guide_network(source: MobilityGraph) -> GuideNetwork:
    lines = [(edge.edge_id, list(edge.points)) for edge in source.edges.values()
             if SOURCE_TYPES & set(edge.allowed_types) and not edge.edge_id.startswith("BAY_LINK/") and not edge.sidewalk_section]
    cuts, links = _cuts(lines)
    junctions = _Junctions()
    raw_edges: List[Dict] = []
    pieces: Dict[str, GuidePiece] = {}

    def add(edge_id: str, coordinates: List[Point], source_edge: Optional[str]) -> None:
        start, end = junctions.of(coordinates[0]), junctions.of(coordinates[-1])
        if start == end:
            return
        raw_edges.append({"id": edge_id, "from": f"G{start}", "to": f"G{end}", "kind": GUIDE_TYPE, "allowed_types": [GUIDE_TYPE],
                          "coordinates": [list(point) for point in coordinates], "bidirectional": True, "derived": False})
        pieces[edge_id] = GuidePiece(source_edge)

    for line_index, (edge_id, points) in enumerate(lines):
        for number, piece in enumerate(_pieces(points, cuts.get(line_index, ()))):
            add(f"{edge_id}~{number}", piece, edge_id)
    for number, (end, foot) in enumerate(links):
        add(f"JOIN~{number}", [end, foot], None)
    nodes = [{"id": f"G{index}", "x": point[0], "z": point[1]} for index, point in enumerate(junctions.points)]
    return GuideNetwork(MobilityGraph({"metadata": {}, "nodes": nodes, "pois": [], "edges": raw_edges}), pieces)
