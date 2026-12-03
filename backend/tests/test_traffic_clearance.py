from simulation.clearance import TrafficOccupancy


def car(key: str, x: float, z: float, heading: float = 0) -> dict:
    return {"id": key, "x": x, "z": z, "heading": heading, "type": "car",
            "dimensions": {"length": 4.5, "width": 1.8}}


def person(key: str, x: float, z: float, heading: float) -> dict:
    return {"id": key, "x": x, "z": z, "heading": heading, "type": "person",
            "dimensions": {"shape": "circle", "radius": 0.35}}


def test_people_on_opposing_keep_right_lanes_pass_but_still_yield_to_cars():
    # Keep-right lanes sit 0.34 m either side of the sidewalk line.
    east = person("east", 0, 0.34, 90)
    west = person("west", 1.2, -0.34, 270)
    occupied = TrafficOccupancy([east, west, car("car", 4, 0, 90)])
    assert occupied.allows(east, 1.0, 0.34, 90)
    occupied.reserve(east, 1.0, 0.34, 90)
    assert occupied.allows(west, 0.2, -0.34, 270)
    assert not occupied.allows(east, 2.0, 0.34, 90)


def test_crossing_sweeps_cannot_share_an_intersection_in_one_update():
    east = car("east", -6, 0, 90)
    north = car("north", 0, -6)
    occupied = TrafficOccupancy([east, north])
    assert occupied.allows(east, 6, 0, 90)
    occupied.reserve(east, 6, 0, 90)
    assert not occupied.allows(north, 0, 6, 0)


def test_parallel_lanes_pass_but_blocked_arrivals_and_side_swipes_yield():
    first = car("first", 0, 0)
    other = car("other", 3, -5, 180)
    occupied = TrafficOccupancy([first])
    assert occupied.allows(other, 3, 5, 180)
    assert not occupied.allows(other, 0, 0, 180, spawn=True)
    assert not occupied.allows(other, 0, 4, 90)


def test_turning_through_a_parked_car_is_blocked_even_if_both_end_poses_fit():
    parked = car("parked", 3, 0)
    turning = car("turning", 0, 0)
    occupied = TrafficOccupancy([parked])
    assert occupied.allows(turning, 0, 0, 180, spawn=True)
    assert not occupied.allows(turning, 0, 0, 180)


def test_front_car_can_pull_away_and_start_turning_in_a_close_queue():
    rear = car("rear", 0, 0)
    front = car("front", 0, 4.68)
    occupied = TrafficOccupancy([rear, front])
    assert occupied.allows(front, 0, 4.88, 4)
