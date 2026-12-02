from simulation.clearance import Footprint
from simulation.junction_flow import JunctionFlow


def rectangle(x, z, heading):
    return Footprint.sweep({"dimensions": {"length": 4.2, "width": 1.8}}, x, z, heading, True)


def car(agent_id, x, z):
    return {"id": agent_id, "type": "car", "x": x, "z": z, "route_distance": 0}


def test_crossing_holds_one_car_before_the_shared_ground_then_reopens():
    flow = JunctionFlow()
    first = [(d, rectangle(0, d - 12, 0)) for d in range(0, 25, 2)]
    second = [(d, rectangle(d - 12, 0, 90)) for d in range(0, 25, 2)]
    vehicles = [car("a", 0, -12), car("b", -12, 0)]
    plans = {"a": first, "b": second}
    caps = flow._limits(vehicles, plans)
    assert set(caps) == {"b"}
    assert 0 < caps["b"] < 12
    vehicles[1]["route_distance"] = caps["b"]
    vehicles[0]["route_distance"] = 12
    assert flow._limits(vehicles, plans)["b"] == caps["b"]
    vehicles[0]["route_distance"] = 24
    assert flow._limits(vehicles, {"a": first[-1:], "b": second}) == {}


def test_parallel_lanes_can_pass():
    flow = JunctionFlow()
    forward = [(d, rectangle(1.5, d, 0)) for d in range(0, 22, 2)]
    reverse = [(d, rectangle(-1.5, 20 - d, 180)) for d in range(0, 22, 2)]
    vehicles = [car("a", 1.5, 0), car("b", -1.5, 20)]
    assert flow._limits(vehicles, {"a": forward, "b": reverse}) == {}


def test_queued_car_cannot_reserve_a_crossing_beyond_the_car_in_front():
    flow = JunctionFlow()
    behind = [(d, rectangle(0, d, 0)) for d in range(0, 25, 2)]
    ahead = [(d, rectangle(0, 6 + d, 0)) for d in (0, 2)]
    crossing = [(d, rectangle(d - 14, 18, 90)) for d in range(0, 25, 2)]
    cars = [car("a", 0, 0), car("b", 0, 6), car("c", -14, 18)]
    flow._owners[("a", "c")] = "a"
    assert "c" not in flow._limits(cars, {"a": behind, "b": ahead, "c": crossing})


def test_yielding_car_clears_the_turn_when_its_body_is_blocking_the_incumbent():
    flow = JunctionFlow()
    vehicles = [car("a", 0, -4), car("b", 0, 0)]
    first = [(d, rectangle(0, -4 + d, 0)) for d in range(0, 19, 2)]
    second = [(d, rectangle(d, 0, 90)) for d in range(0, 19, 2)]
    flow._owners[("a", "b")] = "a"
    caps = flow._limits(vehicles, {"a": first, "b": second})
    assert set(caps) == {"a"}


def test_three_conflicting_turns_do_not_wait_on_each_other_in_a_circle():
    flow = JunctionFlow()
    flow._owners = {("a", "b"): "a", ("b", "c"): "b", ("a", "c"): "c"}
    vehicles = [car("a", 0, -12), car("b", -12, 0), car("c", 0, 12)]
    plans = {
        "a": [(d, rectangle(0, d - 12, 0)) for d in range(0, 25, 2)],
        "b": [(d, rectangle(d - 12, 0, 90)) for d in range(0, 25, 2)],
        "c": [(d, rectangle(0, 12 - d, 180)) for d in range(0, 25, 2)],
    }
    assert len(flow._limits(vehicles, plans)) < 3


def test_reverse_yield_only_uses_previously_driven_road_and_cannot_repeat_for_same_pair():
    from types import SimpleNamespace
    from simulation.junction_flow import Approach

    flow = JunctionFlow()
    path = SimpleNamespace(path_id="road", segment_edge_ids=("e",), cumulative_lengths=(0., 30.))
    flow._approaches["a"] = Approach(path, entered_at=9.)
    flow._interlocked["a"] = "b"
    agent = {**car("a", 0, 12), "current_edge": "e", "current_segment": 0, "route_distance": 12.}
    assert flow.retreat_target(agent, 0., 1.) is None
    assert flow.retreat_target(agent, 3., 1.) is None
    for now in range(4, 8):
        target = flow.retreat_target(agent, now, 1.)
        assert target == agent["route_distance"] - .75
        agent["route_distance"] = target
    assert agent["route_distance"] == 9.
    assert flow.retreat_target(agent, 8., 1.) is None
    assert flow.retreat_target(agent, 20., 1.) is None


def test_a_rear_obstacle_stops_the_entire_reverse_step():
    from types import SimpleNamespace
    from simulation.clearance import TrafficOccupancy
    from simulation.simulation_engine import SimulationEngine

    entity = {**car("a", 0, 12), "heading": 0., "speed": 0., "dimensions": {"length": 4., "width": 2.},
              "current_edge": "e", "current_segment": 0, "route_distance": 12.}
    rear = dict(entity, id="rear", z=7.5)
    occupancy = TrafficOccupancy([entity, rear])
    engine = SimpleNamespace(simulation_time=7, restrictions=SimpleNamespace(blocked={"car": set()}),
                             junction_flow=SimpleNamespace(retreat_target=lambda *_: 11.25))
    engine._available_pose = lambda a, p, d, dt, occ: (0., d, 0., 0) if occ.allows(a, 0., d, 0.) else None
    assert SimulationEngine._advance_safely(engine, entity, SimpleNamespace(edge_kinds=("allowed_road",)),
                                           1., occupancy) == (0, 0.)
    assert entity["route_distance"] == entity["z"] == 12.
    assert entity["speed"] == 0.
