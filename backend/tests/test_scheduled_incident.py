import math
from pathlib import Path

from simulation.clearance import TrafficOccupancy
from simulation.mobility_graph import MobilityGraph
from simulation.polygon_index import PolygonIndex
from simulation.runtime_network import load_polygon_indexes, load_runtime_graph
from simulation.scheduled_incident import ScheduledTrafficIncident


def straight_road() -> MobilityGraph:
    return MobilityGraph({
        "pois": [],
        "nodes": [{"id": "a", "x": 0, "z": 0}, {"id": "b", "x": 80, "z": 0}],
        "edges": [{"id": "e", "from": "a", "to": "b", "kind": "allowed_road",
                   "allowed_types": ["car"], "road_ids": ["RD_test"], "coordinates": [[0, 0], [80, 0]]}],
    })


def test_one_pair_meets_and_drives_away_every_180_seconds():
    schedule = ScheduledTrafficIncident(straight_road(), None)
    contacts = []
    for now in range(560):
        grid = TrafficOccupancy()
        event = schedule.advance(now, 2, set(), grid)
        if event:
            contacts.append(event)
        scene = schedule.snapshot()
        if not scene:
            assert not schedule.reservations
            continue
        front, rear = scene["vehicles"]
        assert front["type"] == rear["type"] == "car"
        assert front["id"] != rear["id"]
        separation = math.hypot(front["x"] - rear["x"], front["z"] - rear["z"])
        if scene["phase"] == "contact":
            assert abs(separation - 4.5) < 1e-8
        else:
            assert separation > 4.5
        for car in scene["vehicles"]:
            assert not grid.allows(car, car["x"], car["z"], car["heading"], spawn=True)
    assert [event["simulation_time"] for event in contacts] == [180, 360, 540]
    assert len({event["event_id"] for event in contacts}) == 3
    assert all(event["safety_event"] == "COLLISION" for event in contacts)


def test_reserved_space_is_required_and_skipped_slots_do_not_accumulate():
    schedule = ScheduledTrafficIncident(straight_road(), None)
    schedule.advance(174, 2, set(), TrafficOccupancy())
    blocker = dict(schedule.reservations[0], id="parked_car", state="PARKED", speed=0,
                   dimensions={"length": 4.5, "width": 1.8})
    schedule.reset(0)
    assert not schedule.advance(180, 2, set(), TrafficOccupancy([blocker]))
    assert schedule.snapshot() is None
    assert not schedule.advance(198, 2, set(), TrafficOccupancy())
    assert not schedule.advance(360, 2, {"e"}, TrafficOccupancy())
    assert schedule.snapshot() is None


def test_disabled_events_and_single_car_do_not_stage_a_crash():
    schedule = ScheduledTrafficIncident(straight_road(), None)
    assert not schedule.advance(174, 1, set(), TrafficOccupancy())
    assert schedule.snapshot() is None
    assert not schedule.advance(180, 2, set(), TrafficOccupancy(), enabled=False)
    assert schedule.snapshot() is None
    schedule.reset(0)
    assert not schedule.advance(179, 2, set(), TrafficOccupancy())
    assert schedule.advance(180, 2, set(), TrafficOccupancy())


def test_real_campus_scene_is_on_a_road_and_uses_a_second_site_if_occupied():
    data = Path(__file__).resolve().parents[1] / "simulation" / "data"
    graph = MobilityGraph(load_runtime_graph(data)[0])
    walkable, roads = load_polygon_indexes(data)
    surfaces = PolygonIndex.merge(walkable, roads, priority=("crossing", "sidewalk", "road"))
    schedule = ScheduledTrafficIncident(graph, surfaces)
    schedule.advance(174, 2, set(), TrafficOccupancy())
    first = schedule.reservations[0]
    schedule.reset(0)
    schedule.advance(174, 2, set(), TrafficOccupancy([dict(first, id="obstacle")]))
    second = schedule.reservations[0]
    assert (first["x"], first["z"]) != (second["x"], second["z"])
    for now in range(174, 198):
        schedule.advance(now, 2, set(), TrafficOccupancy())
        assert all(surfaces.classify(car["x"], car["z"]) == "road" for car in schedule.snapshot()["vehicles"])
