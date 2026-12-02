"""Swept-disc tests against the surveyed sidewalk union and exclusion polygons."""

from __future__ import annotations

import math
from collections import defaultdict

try:
    from .mobility_graph import Point
    from .polygon_index import PolygonIndex
except ImportError:
    from mobility_graph import Point
    from polygon_index import PolygonIndex

SHOULDER_RADIUS = 0.35
CELL = 8.0


def _cells(a: Point, b: Point, pad: float = 0.0):
    for x in range(
        math.floor((min(a[0], b[0]) - pad) / CELL),
        math.floor((max(a[0], b[0]) + pad) / CELL) + 1,
    ):
        for z in range(
            math.floor((min(a[1], b[1]) - pad) / CELL),
            math.floor((max(a[1], b[1]) + pad) / CELL) + 1,
        ):
            yield x, z


def point_segment_distance_sq(p: Point, a: Point, b: Point) -> float:
    dx, dz = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dz * dz
    t = (
        max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length_sq))
        if length_sq
        else 0.0
    )
    return (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dz) ** 2


def _distance_sq(a: Point, b: Point, c: Point, d: Point) -> float:
    def cross(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    if cross(a, b, c) * cross(a, b, d) < 0 and cross(c, d, a) * cross(c, d, b) < 0:
        return 0.0
    return min(
        point_segment_distance_sq(a, c, d),
        point_segment_distance_sq(b, c, d),
        point_segment_distance_sq(c, a, b),
        point_segment_distance_sq(d, a, b),
    )


class SidewalkSurface:
    def __init__(self, index: PolygonIndex, worksites: list) -> None:
        self.sidewalks = PolygonIndex(
            p for p in index.polygons if p["class"] == "sidewalk"
        )
        blocked_classes = {"road", "lot", "crossing", "crossing_estimated"}
        self.excluded = PolygonIndex(
            [p for p in index.polygons if p["class"] in blocked_classes] + worksites
        )
        self.borders = defaultdict(list)
        for polygon in [*self.sidewalks.polygons, *self.excluded.polygons]:
            for ring in polygon["rings"]:
                for a, b in zip(ring, ring[1:]):
                    for cell in _cells(a, b):
                        self.borders[cell].append((a, b))

    def allows_move(self, x0: float, z0: float, x1: float, z1: float) -> bool:
        # A capsule can leave a polygon (or enter a hole) only if its swept centre comes
        # within one shoulder radius of an edge. This also catches thin gaps between samples.
        if not self.sidewalks.contains(x0, z0) or self.excluded.contains(x0, z0):
            return False
        a, b = (x0, z0), (x1, z1)
        left, right = min(x0, x1) - SHOULDER_RADIUS, max(x0, x1) + SHOULDER_RADIUS
        low, high = min(z0, z1) - SHOULDER_RADIUS, max(z0, z1) + SHOULDER_RADIUS
        for cell in _cells(a, b, SHOULDER_RADIUS):
            for c, d in self.borders.get(cell, ()):
                if (
                    max(c[0], d[0]) < left
                    or min(c[0], d[0]) > right
                    or max(c[1], d[1]) < low
                    or min(c[1], d[1]) > high
                ):
                    continue
                if _distance_sq(a, b, c, d) <= SHOULDER_RADIUS**2:
                    return False
        return True

    def allows(self, x: float, z: float) -> bool:
        return self.allows_move(x, z, x, z)
