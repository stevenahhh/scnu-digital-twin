from simulation.mobility_graph import MobilityGraph
from simulation.road_admission import RoadAdmission


def test_one_lane_keeps_opposing_departures_out_until_the_last_follower_clears():
    graph = MobilityGraph({
        "nodes": [{"id": key, "x": x, "z": 0} for key, x in (("A", 0), ("B", 25), ("C", 60))],
        "pois": [{"poi_id": key, "node_id": key, "allowed_types": ["car"]} for key in "ABC"],
        "edges": [{"id": a+b, "from": a, "to": b, "kind": "allowed_road", "width_m": 3.5, "bidirectional": True,
                   "allowed_types": ["car", "scooter"], "coordinates": [[x, 0], [y, 0]]}
                  for a, b, x, y in (("A", "B", 0, 25), ("B", "C", 25, 60))],
    })
    inbound = graph.shortest_path("A", "C", "car")
    outbound = graph.shortest_path("B", "A", "car")
    meter = RoadAdmission(graph)
    first, second, other = ({"id": n, "type": "car"} for n in ("one", "two", "three"))
    assert meter.admit(first, inbound, 0)
    assert meter.admit(second, inbound, 0)
    assert not meter.admit(other, outbound, 0)
    meter.advance(first["id"], 33)
    assert not meter.admit(other, outbound, 0)
    meter.advance(second["id"], 33)
    assert meter.admit(other, outbound, 0)


def test_separate_driveways_of_one_lot_do_not_admit_conflicting_manoeuvres():
    locations = {"N": (0, 0), "S": (0, 20), "P": (5, 7), "Q": (5, 13)}
    graph = MobilityGraph({
        "nodes": [{"id": key, "x": x, "z": z} for key, (x, z) in locations.items()],
        "pois": [{"poi_id": key, "node_id": key, "allowed_types": ["car"]} for key in locations],
        "edges": [{"id": "BAY_LINK/LOT_A/" + b, "from": a, "to": b, "kind": "parking_connection",
                   "allowed_types": ["car"], "bidirectional": True, "coordinates": [locations[a], locations[b]]}
                  for a, b in (("N", "P"), ("S", "Q"))],
    })
    meter = RoadAdmission(graph)
    entering = graph.shortest_path("N", "P", "car")
    leaving = graph.shortest_path("Q", "S", "car")
    first, other = ({"id": name, "type": "car"} for name in ("enter", "leave"))
    assert meter.admit(first, entering, 0)
    assert not meter.admit(other, leaving, 0)
    meter.finish(first["id"])
    assert meter.admit(other, leaving, 0)
