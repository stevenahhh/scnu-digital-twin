import math
import pytest

from simulation.guide_network import build_guide_network
from simulation.parking import NoLegalParkingRoute
from simulation.simulation_engine import SimulationEngine


def test_marked_stalls_turn_over_and_building_totals_follow_physical_cars():
    engine=SimulationEngine(seed=42)
    engine.configure("normal",{"car":12,"person":0,"scooter":0})
    book=engine.parking
    initial=set(book.occupied.values())
    assert len(initial)==3
    assert book.counts()["BLD_D4"]["capacity"]>0
    assert all(engine.entities[key]["visible"] for key in initial)
    assert not any(piece.source_edge and piece.source_edge.startswith("BAY_LINK/")
                   for piece in build_guide_network(engine.graph).edges.values())
    arrivals=set()
    departures=set()
    engine.start()
    # Initial parking visits last 20–45 s; their next legal departure may wait
    # for traffic on the exit corridor. Observe both directions for 3 minutes.
    for _ in range(360):
        engine.step(.5)
        counted={}
        for poi,car_id in book.occupied.items():
            car=engine.entities[car_id]
            assert car["visible"] and car["parking_bay"]==poi
            counted[car["parking_building"]]=counted.get(car["parking_building"],0)+1
            if car["trip_status"]=="PARKED":
                bay=book.bays[poi]
                assert math.hypot(car["x"]-bay.x,car["z"]-bay.z)<.01
                assert car["speed"]==0
                assert bay.fits(car["x"], car["z"], car["heading"], car["dimensions"])
                if car_id not in initial:
                    arrivals.add(car_id)
        assert counted=={k:v["occupied"] for k,v in book.counts().items() if v["occupied"]}
        departures|=initial-set(book.occupied.values())
    assert arrivals and departures
    assert set(book.occupied.values()) & initial  # at least one longer visit


def test_closed_bay_exit_waits_in_place_and_reroute_returns_unused_reservation():
    engine=SimulationEngine(seed=3)
    engine.configure("normal",{"car":8,"scooter":0,"person":0})
    book=engine.parking
    poi,car_id=next(iter(book.occupied.items()))
    car=engine.entities[car_id]
    px,pz=car["x"],car["z"]
    edge=engine.graph.adjacency[poi][0][1].edge_id
    engine.restrictions.blocked["car"]=frozenset({edge})
    book.departures(engine,400)
    assert (car["x"],car["z"],car["trip_status"])==(px,pz,"PARKED")
    book.release_rerouted(car_id,poi,"EXTERNAL_BACK_GATE")
    assert book.reserved[poi]==car_id
    book.reserved["unused"]="car_example"
    book.release_rerouted("car_example","unused","EXTERNAL_BACK_GATE")
    assert "unused" not in book.reserved


def test_every_admitted_stall_contains_the_entire_aligned_car_and_only_that_pose_can_park():
    engine = SimulationEngine(seed=3)
    book = engine.parking
    dimensions = engine.risk_engine.agent_dimensions["car"]
    assert book.bays
    # The published through lane EDGE_ROAD_0164 crosses this painted row.
    # A sedan previously parked at S4 and permanently blocked southbound traffic.
    assert not any("LOT_E244011_N263891/R13/" in poi for poi in book.bays)
    for bay in book.bays.values():
        assert len(bay.footprint) == 4
        assert bay.fits(bay.x, bay.z, bay.heading, dimensions)
        assert not bay.fits(bay.x, bay.z, bay.heading, {"length": 15, "width": 4})
        car = {"id": "probe", "destination": bay.poi, "dimensions": dimensions,
               "x": bay.x, "z": bay.z, "heading": bay.heading}
        book.reserved[bay.poi] = car["id"]
        assert not book.arrive({**car, "x": bay.x + 4}, 0)
        assert not book.arrive({**car, "heading": bay.heading + 90}, 0)
        assert book.arrive(car, 0)


def test_unreachable_bays_and_exits_cannot_turn_generic_parking_poi_into_a_stall():
    engine = SimulationEngine(seed=4)
    book = engine.parking
    origin = book.destinations[0]
    destination = next(p["poi_id"] for p in engine.graph.pois_for("car") if p["kind"] == "parking")
    path = engine.graph.shortest_path(origin, destination, "car")
    car = {"id": "probe", "dimensions": engine.risk_engine.agent_dimensions["car"]}
    with pytest.raises(NoLegalParkingRoute):
        book.route_car(car, path, frozenset(engine.graph.edges))
