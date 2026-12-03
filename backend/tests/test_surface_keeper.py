import pytest

from simulation.mobility_graph import MobilityGraph
from simulation.polygon_index import PolygonIndex
from simulation.surface_keeper import SurfaceKeeper


def rect(x0, z0, x1, z1, cls="road"):
    return {"rings": [[[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]], "class": cls}


def keeper(*polygons):
    return SurfaceKeeper(PolygonIndex(list(polygons)))


def test_corridor_reports_the_surface_interval_across_the_travel_direction():
    # road 0..100 east, z from -2 (right of eastbound) to +5 (left); normal (0, 1) points left
    lo, hi = keeper(rect(0, -2, 100, 5)).corridor("car", 50, 0, 0.0, 1.0)
    assert lo == pytest.approx(-2.0, abs=0.01)
    assert hi == pytest.approx(5.0, abs=0.01)


def test_adjacent_road_pieces_merge_into_one_corridor():
    lo, hi = keeper(rect(0, -2, 100, 1), rect(0, 1, 100, 4)).corridor("car", 50, 0, 0.0, 1.0)
    assert (lo, hi) == (pytest.approx(-2.0, abs=0.01), pytest.approx(4.0, abs=0.01))


def test_clamp_keeps_the_car_body_inside_on_the_narrow_side():
    # keep-right offset -1.5 m but only 1.2 m of road to the right: a 0.9 m half body plus the 0.15 m margin allows -0.15 m
    assert keeper(rect(0, -1.2, 100, 6)).clamp("car", 50, 0, 0.0, 1.0, -1.5) == pytest.approx(-0.15, abs=0.01)


def test_clamp_leaves_an_offset_that_already_fits():
    assert keeper(rect(0, -4, 100, 4)).clamp("car", 50, 0, 0.0, 1.0, -1.5) == pytest.approx(-1.5)


def test_strip_narrower_than_the_body_centres_the_agent():
    assert keeper(rect(0, -0.2, 100, 1.4)).clamp("car", 50, 0, 0.0, 1.0, -1.0) == pytest.approx(0.6, abs=0.01)


def test_centreline_just_off_the_surface_moves_onto_the_nearest_surface():
    # road starts 1 m to the left of the line: the car moves in by 1 m plus half its width and the margin
    assert keeper(rect(0, 1, 100, 8)).clamp("car", 50, 0, 0.0, 1.0, 0.0) == pytest.approx(2.05, abs=0.01)


def test_surface_far_beyond_the_snap_reach_is_ignored():
    assert keeper(rect(0, 6, 100, 12)).clamp("car", 50, 0, 0.0, 1.0, -1.0) == -1.0


def test_people_keep_to_walkable_classes_and_ignore_the_carriageway():
    walk = keeper(rect(0, -3, 100, 0.5, "road"), rect(0, 0.5, 100, 3, "sidewalk"))
    assert walk.clamp("person", 50, 0, 0.0, 1.0, 0.0) == pytest.approx(0.95, abs=0.01)


def test_unknown_agent_types_are_not_clamped():
    assert keeper(rect(0, -0.5, 100, 0.5)).clamp("scooter", 50, 0, 0.0, 1.0, -2.0) == -2.0


def two_way_road_graph():
    nodes = [{"id": "A", "x": 0, "z": 0}, {"id": "B", "x": 100, "z": 0}]
    pois = [{"poi_id": "PA", "node_id": "A", "allowed_types": ["car"]}, {"poi_id": "PB", "node_id": "B", "allowed_types": ["car"]}]
    edges = [{"id": "E", "from": "A", "to": "B", "kind": "allowed_road", "allowed_types": ["car"], "coordinates": [[0, 0], [100, 0]],
              "bidirectional": True, "derived": False, "width_m": 8.0, "lanes": 2, "lane_offset_cap_m": 2.7}]
    return MobilityGraph({"metadata": {}, "nodes": nodes, "pois": pois, "edges": edges})


def test_interpolate_clamps_each_travel_direction_to_its_own_side():
    # the road polygon is off-centre: 4 m south of the line, 1.5 m north. Eastbound keeps right (south) freely;
    # westbound keeps right (north) and must stop 1.05 m (half body + margin) short of the north edge.
    graph = two_way_road_graph()
    graph.surface_keeper = keeper(rect(0, -4, 100, 1.5))
    east = graph.shortest_path("PA", "PB", "car")
    west = graph.shortest_path("PB", "PA", "car")
    assert graph.interpolate(east, 50, "car")[1] == pytest.approx(-2.0, abs=0.01)
    assert graph.interpolate(west, 50, "car")[1] == pytest.approx(0.45, abs=0.01)


def test_interpolate_without_a_keeper_is_unchanged():
    graph = two_way_road_graph()
    west = graph.shortest_path("PB", "PA", "car")
    assert graph.interpolate(west, 50, "car")[1] == pytest.approx(2.0, abs=0.01)


def test_pose_turns_the_body_through_a_bend_instead_of_pointing_past_it():
    nodes = [{"id": "A", "x": 0, "z": 0}, {"id": "B", "x": 50, "z": 50}]
    pois = [{"poi_id": "PA", "node_id": "A", "allowed_types": ["car"]}, {"poi_id": "PB", "node_id": "B", "allowed_types": ["car"]}]
    edges = [{"id": "E", "from": "A", "to": "B", "kind": "allowed_road", "allowed_types": ["car"], "coordinates": [[0, 0], [50, 0], [50, 50]],
              "bidirectional": False, "derived": False, "width_m": 4.0, "lanes": 1}]
    graph = MobilityGraph({"metadata": {}, "nodes": nodes, "pois": pois, "edges": edges})
    path = graph.shortest_path("PA", "PB", "car")
    x, z, heading, _ = graph.pose(path, 50, "car", body_length=4.5)
    assert heading == pytest.approx(45.0, abs=0.5)
    assert x < 50 and z > 0
    assert graph.pose(path, 20, "car", body_length=4.5)[2] == pytest.approx(90.0)
    assert graph.pose(path, 50, "car")[:3] == graph.interpolate(path, 50, "car")[:3]
