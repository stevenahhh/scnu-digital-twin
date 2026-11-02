"""Registration protects geometry, independently of photo-support classification."""
import math

import pytest
from shapely import Polygon
from shapely.affinity import rotate, translate

from building_forms import RigidRegistration, apply_mass_overrides, fit_lod4_plan


@pytest.mark.parametrize("angle,dx,dy", [(2.0, 3.0, -1.0), (-2.0, -3.0, 2.0)])
def test_recovers_shifted_rotated_plan(angle: float, dx: float, dy: float) -> None:
    target = Polygon([(0, 0), (25, 0), (25, 10), (10, 10), (10, 22), (0, 22)])
    source = translate(rotate(target, angle, origin="centroid"), dx, dy)

    fit = fit_lod4_plan(source, target)

    recovered = translate(rotate(source, fit.rotDeg, origin=fit.origin), fit.dx, fit.dy)
    assert recovered.hausdorff_distance(target) < 0.05
    assert abs(fit.rotDeg + angle) < 0.1
    assert math.hypot(fit.dx + dx, fit.dy + dy) < 0.05
    assert fit.residual_m < 0.05


def test_already_registered_outline_is_not_moved() -> None:
    target = Polygon([(0, 0), (20, 0), (20, 12), (0, 12)])

    fit = fit_lod4_plan(target, target)

    assert math.hypot(fit.dx, fit.dy) < 1e-9
    assert abs(fit.rotDeg) < 1e-9
    assert fit.residual_m < 1e-9


def test_curated_mass_attributes_follow_geometry_instead_of_array_order() -> None:
    unrelated = {"poly": Polygon([(30, 0), (40, 0), (40, 10), (30, 10)]), "top": 10, "base": 0}
    target = {"poly": Polygon([(3, 0), (13, 0), (13, 10), (3, 10)]), "top": 10, "base": 0}
    override = {"id": "building/core", "reference": {"outer": [(0, 0), (10, 0), (10, 10), (0, 10)], "holes": [], "topMetres": 10, "baseMetres": 0}, "look": "brick"}

    result = apply_mass_overrides([unrelated, target], [override], RigidRegistration(3, 0, 0, 0, (0, 0)))

    assert result[1]["look"] == "brick"
    assert "look" not in result[0]
    assert "look" not in target
