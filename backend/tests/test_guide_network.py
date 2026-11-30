import math

import pytest

from simulation.guide_network import GUIDE_TYPE, build_guide_network
from simulation.mobility_graph import MobilityGraph


def graph(*edges):
    nodes, raw = {}, []
    for edge_id, coords, types, bidirectional in edges:
        start, end = f"{edge_id}_A", f"{edge_id}_B"
        nodes[start] = {"id": start, "x": coords[0][0], "z": coords[0][1]}
        nodes[end] = {"id": end, "x": coords[-1][0], "z": coords[-1][1]}
        raw.append({"id": edge_id, "from": start, "to": end, "kind": "shared_path", "allowed_types": types,
                    "coordinates": coords, "bidirectional": bidirectional})
    return MobilityGraph({"metadata": {}, "nodes": list(nodes.values()), "pois": [], "edges": raw})


def route_length(network, start, end, closed=frozenset()):
    steps = network.route(start, end, closed)
    return None if steps is None else sum(step.edge.length for step in steps)


def test_endpoints_a_metre_apart_become_one_junction():
    network = build_guide_network(graph(("W", [[0, 0], [50, 0]], ["person"], True), ("E", [[51, 0], [100, 0]], ["person"], True)))
    assert route_length(network, (0, 0), (100, 0)) == pytest.approx(100, abs=1.5)


def test_a_path_ending_on_the_middle_of_a_road_joins_it():
    # the side path stops 3 m short of the road's centreline: a T junction the source network never split
    network = build_guide_network(graph(("ROAD", [[0, 0], [100, 0]], ["car"], True), ("SIDE", [[50, 3], [50, 60]], ["person"], True)))
    assert route_length(network, (0, 0), (50, 60)) == pytest.approx(50 + 3 + 57, abs=0.5)


def test_one_way_links_are_walkable_both_ways_for_guidance():
    network = build_guide_network(graph(("ONEWAY", [[0, 0], [80, 0]], ["car"], False)))
    assert route_length(network, (80, 0), (0, 0)) == pytest.approx(80)


def test_links_nobody_may_use_are_left_out():
    network = build_guide_network(graph(("BIKE", [[0, 0], [80, 0]], ["scooter"], True), ("WALK", [[0, 0], [0, 50]], ["person"], True)))
    assert all(edge.source_edge != "BIKE" for edge in network.edges.values())


def test_a_closed_source_link_closes_every_piece_of_it():
    network = build_guide_network(graph(
        ("SHORT", [[0, 0], [100, 0]], ["person"], True),
        ("UP", [[0, 0], [0, 40]], ["person"], True), ("TOP", [[0, 40], [100, 40]], ["person"], True), ("DOWN", [[100, 40], [100, 0]], ["person"], True),
        ("SIDE", [[50, 2], [50, -30]], ["person"], True),
    ))
    assert route_length(network, (0, 0), (100, 0)) == pytest.approx(100)
    assert route_length(network, (0, 0), (100, 0), closed={"SHORT"}) == pytest.approx(180)


def test_snap_finds_the_nearest_junction():
    network = build_guide_network(graph(("W", [[0, 0], [50, 0]], ["person"], True)))
    node_id, distance = network.snap(48, 4)
    assert (network.graph.nodes[node_id]["x"], network.graph.nodes[node_id]["z"]) == (50, 0)
    assert distance == pytest.approx(math.hypot(2, 4))
    assert GUIDE_TYPE in next(iter(network.graph.edges.values())).allowed_types
