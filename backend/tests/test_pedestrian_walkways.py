import pytest

from simulation.pedestrian_walkways import SidewalkSurface
from simulation.polygon_index import PolygonIndex


def rectangle(kind, x0, z0, x1, z1):
    return {
        "class": kind,
        "rings": [[(x0, z0), (x0, z1), (x1, z1), (x1, z0), (x0, z0)]],
    }


def test_swept_shoulders_do_not_cross_narrow_fence_or_kerb():
    walk = rectangle("sidewalk", 0, 0, 20, 4)
    zone = rectangle("worksite", 9.99, 1, 10.01, 3)
    surface = SidewalkSurface(PolygonIndex([walk]), [zone])
    assert surface.allows(2, 2) and surface.allows(18, 2)
    assert not surface.allows_move(2, 2, 18, 2)
    assert not surface.allows_move(2, 2, 2, 0.2)
    assert surface.allows_move(2, 0.5, 18, 0.5)


@pytest.fixture(scope="module")
def engine():
    from simulation.simulation_engine import SimulationEngine

    return SimulationEngine(seed=37)


def test_fences_and_closed_buildings_are_excluded_even_at_spawn(engine):
    walkways = engine.walkways
    assert walkways
    sites = {p["id"]: p for p in walkways.excluded.polygons if p["class"] == "worksite"}
    assert sites.keys() == {"BLD_C1", "BLD_E2"}
    for x, z in [(332, -54), (276, -209)]:
        assert walkways.excluded.contains(x, z, ["worksite"])
        assert not walkways.allows(x, z)
    assert walkways.excluded.contains(0, 0, ["building"])
    assert not walkways.allows(0, 0)


def test_real_population_spawns_walks_and_stays_on_sidewalks(engine):
    engine.configure("normal", {"person": 100, "car": 0, "scooter": 0})
    engine.start()
    travelled = set()
    for _ in range(12):
        for p in engine.entities.values():
            if not p["visible"]:
                continue
            assert p["surface_class"] == "sidewalk"
            assert engine.walkways.allows_move(
                p["previous_x"], p["previous_z"], p["x"], p["z"]
            )
            assert p["destination"].startswith("WALK_STOP_")
            if p["route_distance"] and p["speed"] > 0.3:
                travelled.add(p["id"])
        engine.step(0.25)
    assert len(travelled) > 70
