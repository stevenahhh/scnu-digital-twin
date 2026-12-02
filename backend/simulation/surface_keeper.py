from __future__ import annotations

import math
from typing import Dict, FrozenSet, List, Mapping, Optional, Tuple

try:
    from .polygon_index import PolygonIndex, point_in_rings
except ImportError:
    from polygon_index import PolygonIndex, point_in_rings


# Surfaces each agent type may occupy. A crossing is painted on the carriageway, so cars drive over it too.
AGENT_SURFACES: Mapping[str, FrozenSet[str]] = {
    "car": frozenset({"road", "lot", "crossing", "crossing_estimated"}),
    "person": frozenset({"sidewalk", "plaza", "walkway_estimated", "crossing", "crossing_estimated", "island"}),
}
# Half body widths (m, estimated): a car 1.8 m wide, a person's shoulders 0.6 m.
HALF_WIDTH_M: Mapping[str, float] = {"car": 0.9, "person": 0.3}
# How far across the travel direction to look for the surface, and how far a point already off it may be moved.
PROBE_REACH_M = 8.0
SNAP_REACH_M = 3.0
# Polygon pieces of one surface share edges; gaps up to this size count as one surface.
MERGE_GAP_M = 0.05
# Clearance kept between the body and the surface edge, so heading smoothing cannot tip a body edge over the kerb.
EDGE_MARGIN_M = 0.15
CACHE_LIMIT = 200_000


class SurfaceKeeper:
    """Keeps an agent's body on the surfaces its type may use, measured across the direction of travel.

    corridor() casts a line through (x, z) along the left normal (nx, nz) and returns the signed extent (lo, hi), in
    metres along that normal, of the surface interval under the point (or the nearest one within SNAP_REACH_M).
    clamp() moves a lateral offset into that interval so the whole body width fits, or centres the agent when the
    surface is narrower than the body. The result depends on the travel direction, so each direction of a two-way road
    gets its own clearance.
    """

    def __init__(self, index: PolygonIndex, surfaces: Mapping[str, FrozenSet[str]] = AGENT_SURFACES,
                 half_widths: Mapping[str, float] = HALF_WIDTH_M) -> None:
        self.index = index
        self.surfaces = dict(surfaces)
        self.half_widths = dict(half_widths)
        self._cache: Dict[Tuple, Optional[Tuple[float, float]]] = {}

    def handles(self, agent_type: Optional[str]) -> bool:
        return agent_type in self.surfaces

    def corridor(self, agent_type: str, x: float, z: float, nx: float, nz: float) -> Optional[Tuple[float, float]]:
        key = (agent_type, round(x * 4), round(z * 4), round(math.degrees(math.atan2(nx, nz))))
        if key in self._cache:
            return self._cache[key]
        intervals = self._intervals(self.surfaces[agent_type], float(x), float(z), float(nx), float(nz))
        found = next((span for span in intervals if span[0] <= 0.0 <= span[1]), None)
        if found is None:
            near = [span for span in intervals if min(abs(span[0]), abs(span[1])) <= SNAP_REACH_M]
            found = min(near, key=lambda span: min(abs(span[0]), abs(span[1])), default=None)
        if len(self._cache) >= CACHE_LIMIT:
            self._cache.clear()
        self._cache[key] = found
        return found

    def clamp(self, agent_type: Optional[str], x: float, z: float, nx: float, nz: float, offset: float) -> float:
        if not self.handles(agent_type):
            return offset
        span = self.corridor(agent_type, x, z, nx, nz)
        if span is None:
            return offset
        lo, hi = span
        half = self.half_widths.get(agent_type, 0.0) + EDGE_MARGIN_M
        if hi - lo < 2 * half:
            return (lo + hi) / 2
        return min(max(offset, lo + half), hi - half)

    def keep_bumpers_on_road(self, x: float, z: float, fx: float, fz: float, length: float) -> tuple[float, float]:
        """Keep both corners of each bumper clear of the kerb on a turn."""
        nx, nz = -fz, fx
        low, high = -SNAP_REACH_M, SNAP_REACH_M
        margin = self.half_widths["car"] + EDGE_MARGIN_M
        for station in (-length / 2, 0., length / 2):
            span = self.corridor("car", x + station * fx, z + station * fz, nx, nz)
            if span is None:
                return x, z
            low = max(low, span[0] + margin)
            high = min(high, span[1] - margin)
        if low > high:
            return x, z
        shift = min(max(0., low), high)
        return x + nx * shift, z + nz * shift

    def _intervals(self, classes: FrozenSet[str], x: float, z: float, nx: float, nz: float) -> List[Tuple[float, float]]:
        ax, az = x - nx * PROBE_REACH_M, z - nz * PROBE_REACH_M
        bx, bz = x + nx * PROBE_REACH_M, z + nz * PROBE_REACH_M
        size = self.index.cell_size
        candidates = set()
        for cx in range(math.floor(min(ax, bx) / size), math.floor(max(ax, bx) / size) + 1):
            for cz in range(math.floor(min(az, bz) / size), math.floor(max(az, bz) / size) + 1):
                candidates.update(self.index.cells.get((cx, cz), ()))
        spans: List[Tuple[float, float]] = []
        for polygon_index in candidates:
            polygon = self.index.polygons[polygon_index]
            if polygon.get("class") not in classes:
                continue
            box = polygon["box"]
            if box[2] < min(ax, bx) or box[0] > max(ax, bx) or box[3] < min(az, bz) or box[1] > max(az, bz):
                continue
            spans.extend(self._polygon_spans(polygon["rings"], ax, az, nx, nz))
        spans.sort()
        merged: List[Tuple[float, float]] = []
        for lo, hi in spans:
            if merged and lo <= merged[-1][1] + MERGE_GAP_M:
                merged[-1] = (merged[-1][0], max(merged[-1][1], hi))
            else:
                merged.append((lo, hi))
        return merged

    @staticmethod
    def _polygon_spans(rings, ax: float, az: float, nx: float, nz: float) -> List[Tuple[float, float]]:
        # parameters t in [0, 2 * reach] where the probe a + t * n crosses a ring edge (even-odd over all rings)
        length = 2 * PROBE_REACH_M
        crossings = []
        for ring in rings:
            for (px, pz), (qx, qz) in zip(ring, ring[1:]):
                ex, ez = float(qx) - float(px), float(qz) - float(pz)
                denominator = nx * ez - nz * ex
                if abs(denominator) < 1e-12:
                    continue
                wx, wz = float(px) - ax, float(pz) - az
                t = (wx * ez - wz * ex) / denominator
                u = (wx * nz - wz * nx) / denominator
                if 0.0 <= t <= length and 0.0 <= u < 1.0:
                    crossings.append(t)
        crossings.sort()
        inside = point_in_rings(ax, az, rings)
        spans, start = [], 0.0 if inside else None
        for t in crossings:
            if start is None:
                start = t
            else:
                if t > start:
                    spans.append((start - PROBE_REACH_M, t - PROBE_REACH_M))
                start = None
        if start is not None:
            spans.append((start - PROBE_REACH_M, length - PROBE_REACH_M))
        return spans
