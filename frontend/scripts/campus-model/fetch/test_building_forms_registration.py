"""Registration protects geometry, independently of photo-support classification."""
import math

import pytest
from shapely import Polygon
from shapely.affinity import rotate, translate

from building_forms import fit_lod4_plan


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
