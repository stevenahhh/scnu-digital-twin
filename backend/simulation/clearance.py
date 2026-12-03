"""Exclusive ground footprints for one simulation update (simulation metres)."""
from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field


Point = tuple[float, float]
Pose = tuple[float, float, float]


def _corners(x: float, z: float, sn: float, cs: float, length: float, width: float) -> tuple[Point, ...]:
    return tuple((x + i * length * sn + j * width * cs, z + i * length * cs - j * width * sn)
                 for i, j in ((1, 1), (1, -1), (-1, -1), (-1, 1)))


def _convex_hull(points: list[Point]) -> tuple[Point, ...]:
    points = sorted(set(points))

    def boundary(ordered: Iterable[Point]) -> list[Point]:
        chain: list[Point] = []
        for x, z in ordered:
            while len(chain) >= 2:
                ax, az = chain[-2]
                bx, bz = chain[-1]
                if (bx - ax) * (z - bz) > (bz - az) * (x - bx):
                    break
                chain.pop()
            chain.append((x, z))
        return chain[:-1]

    return tuple(boundary(points) + boundary(reversed(points)))


@dataclass(frozen=True, slots=True)
class Footprint:
    x: float
    z: float
    sin: float
    cos: float
    half_length: float
    half_width: float
    motion: tuple[Pose, Pose, float, float] | None = None
    arc_margin: float = 0.0
    _polygon: tuple[Point, ...] = field(default=(), init=False, compare=False, repr=False)

    @classmethod
    def sweep(cls, agent: dict, x: float, z: float, heading: float, spawn: bool) -> Footprint:
        dims = agent["dimensions"]
        width = dims.get("width", 2 * dims.get("radius", .35))
        half_width = width / 2 + .075
        half_length = dims.get("length", width) / 2 + .075
        dx = 0.0 if spawn else x - agent["x"]
        dz = 0.0 if spawn else z - agent["z"]
        turn = 0.0 if spawn else (heading - agent["heading"] + 180) % 360 - 180
        mid = math.radians(heading - turn / 2)
        sn, cs = math.sin(mid), math.cos(mid)
        # Every corner of a turning body stays within this distance of its
        # midpoint orientation. Project travel onto both axes to cover the
        # space between updates, including a vehicle crossing another's path.
        radius = math.hypot(half_width, half_length)
        rotation_margin = 2 * radius * math.sin(math.radians(abs(turn)) / 4)
        # Retain the two body poses for the narrow phase. A corner follows an
        # arc as the centre translates linearly. Its maximum distance from the
        # chord is the sagitta, so a hull enlarged by that amount is conservative.
        moving = abs(turn) > 1e-8 or (abs(dx * cs - dz * sn) > 1e-8 and abs(dx * sn + dz * cs) > 1e-8)
        motion = ((x - dx, z - dz, heading - turn), (x, z, heading), half_length, half_width) if moving else None
        return cls(x - dx / 2, z - dz / 2, sn, cs,
                   min(radius, half_length + rotation_margin) + abs(dx * sn + dz * cs) / 2,
                   min(radius, half_width + rotation_margin) + abs(dx * cs - dz * sn) / 2,
                   motion, radius * (1 - math.cos(math.radians(turn) / 2)))

    def _corners_of_sweep(self) -> tuple[Point, ...]:
        if self._polygon:
            return self._polygon
        if self.motion is None:
            shape = _corners(self.x, self.z, self.sin, self.cos, self.half_length, self.half_width)
        else:
            start, end, length, width = self.motion
            corners: list[Point] = []
            for x, z, heading in (start, end):
                angle = math.radians(heading)
                corners.extend(_corners(x, z, math.sin(angle), math.cos(angle), length, width))
            shape = _convex_hull(corners)
        object.__setattr__(self, "_polygon", shape)
        return shape

    def cells(self) -> Iterator[tuple[int, int]]:
        rx = abs(self.sin) * self.half_length + abs(self.cos) * self.half_width
        rz = abs(self.cos) * self.half_length + abs(self.sin) * self.half_width
        for gx in range(math.floor((self.x - rx) / 8), math.floor((self.x + rx) / 8) + 1):
            for gz in range(math.floor((self.z - rz) / 8), math.floor((self.z + rz) / 8) + 1):
                yield gx, gz

    def overlaps(self, other: Footprint) -> bool:
        # Separating-axis test for the two oriented rectangles.
        dx, dz = other.x - self.x, other.z - self.z
        along = abs(self.sin * other.sin + self.cos * other.cos)
        across = abs(self.sin * other.cos - self.cos * other.sin)
        for a, b in ((self, other), (other, self)):
            if abs(dx*a.sin + dz*a.cos) >= a.half_length + along*b.half_length + across*b.half_width:
                return False
            if abs(dx*a.cos - dz*a.sin) >= a.half_width + across*b.half_length + along*b.half_width:
                return False
        if self.motion is not None or other.motion is not None:
            first, second = self._corners_of_sweep(), other._corners_of_sweep()
            margin = self.arc_margin + other.arc_margin
            for polygon in (first, second):
                for index, (x, z) in enumerate(polygon):
                    end_x, end_z = polygon[index-1]
                    nx, nz = z - end_z, end_x - x
                    pad = margin * math.hypot(nx, nz)
                    projections = [px * nx + pz * nz for px, pz in first]
                    other_projections = [px * nx + pz * nz for px, pz in second]
                    if max(projections) + pad <= min(other_projections) or max(other_projections) + pad <= min(projections):
                        return False
        return True


class TrafficOccupancy:
    """Keep old positions until the tick ends; an approved move reserves its entire sweep.

    People do not hold exclusive space against other people. Opposing keep-right
    walking lanes are closer than two body widths, so mutual exclusion would
    freeze every pair that meets head-on; people still yield to vehicles.
    """

    def __init__(self, entities: Iterable[dict] = ()) -> None:
        self._grid: dict[tuple[int, int], dict[str, Footprint]] = defaultdict(dict)
        self._people: set[str] = set()
        for agent in entities:
            if agent.get("active", True) and agent.get("visible", True):
                self.reserve(agent, agent["x"], agent["z"], agent["heading"], spawn=True)

    def allows(self, agent: dict, x: float, z: float, heading: float, *, spawn: bool = False) -> bool:
        footprint = Footprint.sweep(agent, x, z, heading, spawn)
        walking = agent["type"] == "person"
        return all(agent_id == agent["id"] or (walking and agent_id in self._people) or not footprint.overlaps(other)
                   for cell in footprint.cells() for agent_id, other in self._grid.get(cell, {}).items())

    def reserve(self, agent: dict, x: float, z: float, heading: float, *, spawn: bool = False) -> None:
        footprint = Footprint.sweep(agent, x, z, heading, spawn)
        if agent["type"] == "person":
            self._people.add(agent["id"])
        for cell in footprint.cells():
            self._grid[cell][agent["id"]] = footprint
