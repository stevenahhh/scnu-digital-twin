from __future__ import annotations

import math
import random
from pathlib import Path
from typing import Dict, List, Optional, Tuple

try:
    from .clearance import TrafficOccupancy
    from .scheduled_incident import ScheduledTrafficIncident
    from .pedestrian_walkways import PedestrianWalkways, NoOpenSidewalk
    from .parking import CampusParking, NoLegalParkingRoute
    from .junction_flow import JunctionFlow
    from .road_admission import RoadAdmission
    from .data_loader import load_json
    from .guide_network import GUIDE_TYPE, SOURCE_TYPES, GuideNetwork, build_guide_network
    from .interaction_manager import InteractionManager
    from .conflict_area import ConflictAreaManager
    from .behavior_manager import BehaviorManager
    from .mobility_graph import GraphPath, MobilityGraph
    from .network_provenance import network_provenance
    from .od_manager import ODManager
    from .risk_engine import RiskEngine
    from .polygon_index import PolygonIndex
    from .restriction_manager import Restriction, RestrictionManager
    from .runtime_network import load_polygon_indexes, load_runtime_graph
    from .schemas import RestrictionRequest
    from .scenario_manager import ScenarioManager
    from .statistics_manager import StatisticsManager
    from .surface_keeper import SurfaceKeeper
    from .trip_manager import TripManager
except ImportError:
    from clearance import TrafficOccupancy
    from scheduled_incident import ScheduledTrafficIncident
    from pedestrian_walkways import PedestrianWalkways, NoOpenSidewalk
    from parking import CampusParking, NoLegalParkingRoute
    from junction_flow import JunctionFlow
    from road_admission import RoadAdmission
    from data_loader import load_json
    from guide_network import GUIDE_TYPE, SOURCE_TYPES, GuideNetwork, build_guide_network
    from interaction_manager import InteractionManager
    from conflict_area import ConflictAreaManager
    from behavior_manager import BehaviorManager
    from mobility_graph import GraphPath, MobilityGraph
    from network_provenance import network_provenance
    from od_manager import ODManager
    from risk_engine import RiskEngine
    from polygon_index import PolygonIndex
    from restriction_manager import Restriction, RestrictionManager
    from runtime_network import load_polygon_indexes, load_runtime_graph
    from schemas import RestrictionRequest
    from scenario_manager import ScenarioManager
    from statistics_manager import StatisticsManager
    from surface_keeper import SurfaceKeeper
    from trip_manager import TripManager


DATA_DIR = Path(__file__).resolve().parent / "data"
ACCELERATION = {
    "car": {"up": 2.0, "down": 4.5},
    "person": {"up": 1.0, "down": 1.8},
    "scooter": {"up": 1.7, "down": 3.2},
}
# A new next edge can change the lane offset on the current one (about 1 m at most); fade that out instead of snapping.
REROUTE_BLEND_S = 1.0
# Building-to-building guidance (estimated): average walking speed, and how far a building point may be from the network.
GUIDE_WALK_SPEED_MPS = 1.3
GUIDE_MAX_SNAP_M = 250.0


class RouteRequestError(ValueError):
    """A guidance request the network cannot answer as asked (same place, too far from any path)."""


class RouteNotFound(LookupError):
    """No connection between the two points (for example every link closed by a restriction)."""


class SimulationEngine:
    """OD-based microscopic internal provider used by the existing API."""

    def __init__(self, data_dir: str | Path = DATA_DIR, seed: int = 42) -> None:
        self.data_dir = Path(data_dir)
        self.random = random.Random(seed)
        self.seed = seed
        graph_payload, self.network_runtime = load_runtime_graph(self.data_dir)
        # measured vs estimated make-up of the network and the committed 60 s separation trace (dashboard, 추정 labels)
        self.network_provenance = network_provenance(self.data_dir) if (self.data_dir / "campus_transport_network.geojson").exists() else None
        self.graph = MobilityGraph(graph_payload)
        walkable, roads = load_polygon_indexes(self.data_dir)
        # surface under each agent (crossing over road over the rest where they overlap); None without polygon files
        self.surface_index = PolygonIndex.merge(*(index for index in (walkable, roads) if index is not None), priority=("crossing", "crossing_estimated", "sidewalk", "island", "walkway_estimated", "plaza", "road", "lot")) if (walkable or roads) else None
        # cars keep inside the carriageway and people on walkable surfaces, per position and travel direction
        if self.surface_index is not None:
            self.graph.surface_keeper = SurfaceKeeper(self.surface_index)
        self.walkways = PedestrianWalkways(self.graph, self.surface_index, self.data_dir) if walkable is not None else None
        self.routes = self.graph  # compatibility for callers that inspect route_id
        self.incidents = ScheduledTrafficIncident(self.graph, self.surface_index)
        self._guide: Optional[GuideNetwork] = None
        self.scenarios = ScenarioManager(self.data_dir / "sample_scenario.json")
        self.risk_engine = RiskEngine(self.data_dir / "risk_config.json")
        self.od = ODManager(self.data_dir / "od_demand.json", self.graph, self.random)
        self.parking = CampusParking(self.graph, self.surface_index, self.data_dir, self.random)
        self.restrictions = RestrictionManager(self.graph)
        self.trip_manager = TripManager(self.graph, self.od, self.random, self.restrictions.blocked, walkways=self.walkways)
        self.interactions = InteractionManager(self.risk_engine)
        self.conflict_areas = ConflictAreaManager(self.data_dir / "conflict_areas.json")
        self.behaviors = BehaviorManager(Path(__file__).resolve().parent / "config" / "behavior_profiles.json", self.random)
        self.statistics_manager = StatisticsManager()
        self.visited_edges = {agent_type: set() for agent_type in ("car", "person", "scooter")}
        self.planned_edges = {agent_type: set() for agent_type in ("car", "person", "scooter")}
        self.status = "stopped"
        self.simulation_time = 0.0
        self.speed_multiplier = 1.0
        self.scenario_name = self.scenarios.default
        self.scenario = self.scenarios.get(self.scenario_name)
        self.entities: Dict[str, Dict] = {}
        self.paths: Dict[str, GraphPath] = {}
        self.entity_counters = {"car": 0, "person": 0, "scooter": 0}
        self.base_counts = {"car": 0, "person": 0, "scooter": 0}
        self.pending_spawns: List[Dict] = []
        self.last_step_events: List[Dict] = []
        self.weather = {"rain": False, "wind_speed": 0.0, "night": False, "source": "default"}
        self.traffic_lights = self._build_traffic_lights()
        self.risk_zone_ids = {str(light["crosswalk_id"]) for light in self.traffic_lights if light.get("crosswalk_id")}
        self.configure(self.scenario_name)

    def _build_traffic_lights(self) -> List[Dict]:
        path = self.data_dir / "traffic_lights.json"
        if not path.exists():
            return []
        payload = load_json(path)
        lights = payload.get("traffic_lights", payload) if isinstance(payload, dict) else payload
        if not isinstance(lights, list):
            raise ValueError("traffic_lights.json은 배열 또는 traffic_lights 배열을 포함해야 합니다.")
        return [dict(light) for light in lights]

    def configure(self, scenario_name: str, counts: Optional[Dict] = None, risk_events_enabled: Optional[bool] = None) -> None:
        scenario = self.scenarios.get(scenario_name)
        if counts:
            scenario["counts"].update({key: int(value) for key, value in counts.items()})
        if risk_events_enabled is not None:
            scenario["risk_events_enabled"] = bool(risk_events_enabled)
        self.scenario_name = scenario_name
        self.scenario = scenario
        self.base_counts = {key: max(0, int(scenario["counts"].get(key, 0))) for key in self.base_counts}
        if scenario.get("weather"):
            self.set_weather({**scenario["weather"], "source": "scenario"})
        self._spawn_entities(self.base_counts)

    def _new_entity(self, entity_type: str, origin: str | None = None, destination: str | None = None) -> Dict:
        self.entity_counters[entity_type] += 1
        entity_id = f"{entity_type}_{self.entity_counters[entity_type]:03d}"
        behavior = self.behaviors.choose(entity_type, self.scenario)
        entity = {
            "id": entity_id,
            "agent_id": entity_id,
            "type": entity_type,
            "agent_type": entity_type,
            "x": 0.0,
            "y": 0.0,
            "z": 0.0,
            "previous_x": 0.0,
            "previous_y": 0.0,
            "previous_z": 0.0,
            "speed": 0.0,
            "desired_speed": 0.0,
            "heading": 0.0,
            "acceleration": 0.0,
            "risk_level": "normal",
            "interaction_state": "NONE",
            "road_id": None,
            "edge_kind": None,
            "in_crosswalk": False,
            "in_risk_zone": False,
            "active": True,
            "visible": True,
            "signal_violation": False,
            "wrong_way": entity_type == "scooter" and self.random.random() < self._violation_probability("wrong_way_probability", behavior),
            "jaywalking": False,
            "emergency": bool(self.scenario.get("emergency_vehicle")) and entity_type == "car" and self.entity_counters[entity_type] == 1,
            "behavior_profile": behavior,
            "dimensions": dict(self.risk_engine.agent_dimensions[entity_type]),
            "route_geometry": "derived_offset" if self.network_runtime.get("derived_allowed") else "authoritative",
            "spawn_time": self.simulation_time,
        }
        path = self.trip_manager.assign(entity, self.simulation_time, self.scenario_name, origin, destination)
        if entity_type == "car":
            path = self.parking.route_car(entity, path, self.restrictions.blocked["car"])
        self.paths[entity_id] = path
        self.planned_edges[entity_type].update(path.edge_ids)
        entity["desired_speed"] = self.trip_manager.desired_speed(entity_type, path, self.scenario) * entity["behavior_profile"]["desired_speed_factor"]
        entity["speed"] = min(0.2, entity["desired_speed"])
        self._update_spatial_state(entity, path, 0)
        self.statistics_manager.register(entity, self.simulation_time)
        return entity

    def _violation_probability(self, key: str, behavior: Dict) -> float:
        """The larger of the scenario and profile probability, lowered to the scenario's probability_caps entry when it has one."""
        value = max(float(self.scenario.get(key, 0)), float(behavior.get(key, 0)))
        cap = self.scenario.get("probability_caps", {}).get(key)
        return value if cap is None else min(value, float(cap))

    def _spawn_entities(self, counts: Dict[str, int]) -> None:
        self.junction_flow = JunctionFlow()
        self.road_admission = RoadAdmission(self.graph)
        self.queued_blocks: dict[str, frozenset[str]] = {}
        self.incidents.reset(self.simulation_time)
        self.parking.reset()
        self.entities.clear()
        self.paths.clear()
        self.pending_spawns.clear()
        self.entity_counters = {"car": 0, "person": 0, "scooter": 0}
        self.statistics_manager.reset()
        self.od.poi_usage.clear()
        self.trip_manager.edge_usage.clear()
        for values in self.visited_edges.values():
            values.clear()
        for values in self.planned_edges.values():
            values.clear()
        occupancy = TrafficOccupancy()
        parked_target = int(counts.get("car", 0) * self.scenario.get("initial_parked_fraction", .25))
        early_arrivals = max(1, counts.get("car", 0) // 8)
        for entity_type in ("car", "person", "scooter"):
            for _ in range(max(0, int(counts.get(entity_type, 0)))):
                try:
                    entity = self._new_entity(entity_type)
                except (NoOpenSidewalk, NoLegalParkingRoute):
                    self._schedule_replacement(entity_type)
                    continue
                # Distribute starts across complete OD routes without changing
                # their origin/destination semantics.
                path = self.paths[entity["id"]]
                if (entity_type == "car" and parked_target and
                        self.parking.seed(entity, occupancy, self.simulation_time, self.paths, self.restrictions.blocked["car"])):
                    parked_target -= 1
                    self.statistics_manager.reposition(entity, self.simulation_time)
                    self.entities[entity["id"]] = entity
                    continue
                arrival = self.parking.arrival_distance(path) if entity_type == "car" and early_arrivals else None
                for _attempt in range(120):
                    near_bay = _attempt == 0 and arrival is not None
                    distance = arrival if near_bay else self.random.uniform(0, path.total_length * 0.78)
                    if self._admit(entity, path, distance, occupancy):
                        if near_bay:
                            early_arrivals -= 1
                        self.statistics_manager.reposition(entity, self.simulation_time)
                        break
                self.entities[entity["id"]] = entity
        self.last_step_events = []

    def _route_pose(self, entity: Dict, path: GraphPath, distance: float) -> Tuple[float, float, float, int]:
        x, z, heading, segment = self.graph.pose(path, distance, entity["type"], self._body_length(entity))
        if entity["type"] == "car":
            x, z, heading = self.parking.maneuver_pose(path, distance, x, z, heading, segment)
        return x, z, heading, segment

    def _admit(self, entity: Dict, path: GraphPath, distance: float, occupancy: TrafficOccupancy) -> bool:
        x, z, heading, segment = self._route_pose(entity, path, distance)
        kind = entity["type"]
        blocked = self.restrictions.blocked[kind]
        legal = (not blocked or blocked.isdisjoint(path.segment_edge_ids[segment:]))
        if kind == "person" and self.walkways is not None:
            legal = legal and self.walkways.allows(x, z)
        candidate = dict(entity, x=x, z=z, heading=heading, route_distance=distance)
        if (not legal or not occupancy.allows(entity, x, z, heading, spawn=True)
                or not self.junction_flow.admits(self.graph, self.parking, candidate, path, self.entities.values(), self.paths)
                or not self.road_admission.admit(candidate, path, distance)):
            entity.update(trip_status="QUEUED", state="WAITING", visible=False, speed=0.0)
            return False
        occupancy.reserve(entity, x, z, heading, spawn=True)
        entity.update(x=x, z=z, previous_x=x, previous_z=z, heading=heading,
                      route_distance=distance, route_progress=distance/max(path.total_length, 1e-9),
                      visible=True, trip_status="MOVING", state="MOVING")
        self._update_spatial_state(entity, path, segment)
        return True

    def start(self, counts: Optional[Dict] = None, scenario_name: Optional[str] = None) -> None:
        if scenario_name or counts:
            self.configure(scenario_name or self.scenario_name, counts)
        self.status = "running"

    def pause(self) -> None:
        if self.status == "running":
            self.status = "paused"

    def resume(self) -> None:
        if self.status == "paused":
            self.status = "running"

    def stop(self) -> None:
        self.status = "stopped"

    def reset(self) -> None:
        self.status = "stopped"
        self.simulation_time = 0.0
        self.speed_multiplier = 1.0
        self.risk_engine.reset()
        self.conflict_areas.reset()
        self.configure(self.scenario_name)

    def set_speed(self, multiplier: float) -> None:
        if not 0.1 <= float(multiplier) <= 10:
            raise ValueError("시뮬레이션 속도는 0.1~10 범위여야 합니다.")
        self.speed_multiplier = float(multiplier)

    def set_weather(self, weather: Dict) -> None:
        self.weather.update(weather)
        self.risk_engine.set_weather(self.weather)

    def add_restriction(self, request: RestrictionRequest) -> Tuple[Restriction, int]:
        restriction = self.restrictions.add(request)
        rerouted = 0
        for entity in self.entities.values():
            if not entity.get("active") or entity.get("trip_status") != "MOVING":
                continue
            old_path = self.paths[entity["id"]]
            path = self.trip_manager.reroute(entity, old_path)
            if path is not None:
                if entity["type"] == "car":
                    self.parking.release_rerouted(entity["id"], old_path.destination, path.destination)
                self.paths[entity["id"]] = path
                self.road_admission.admit(entity, path, entity["route_distance"], rerouted=True)
                self.planned_edges[entity["type"]].update(path.edge_ids)
                distance = entity["route_distance"]
                x, z, _, _ = self._route_pose(entity, path, distance)
                entity["_reroute_blend"] = (entity["x"] - x, entity["z"] - z, self.simulation_time + REROUTE_BLEND_S)
                self._update_spatial_state(entity, path, entity["current_segment"])
                rerouted += 1
        return restriction, rerouted

    def remove_restriction(self, restriction_id: str) -> None:
        self.restrictions.remove(restriction_id)

    @staticmethod
    def _body_length(entity: Dict) -> float:
        # cars only: people and scooters are short enough to follow the line point-wise
        return float(entity["dimensions"].get("length", 0.0)) if entity["type"] == "car" else 0.0

    def _with_reroute_blend(self, entity: Dict, x: float, z: float, distance: float, dt: float) -> Tuple[float, float]:
        if "_reroute_blend" not in entity:
            return x, z
        dx, dz, until = entity["_reroute_blend"]
        share = max(0.0, until - self.simulation_time) / REROUTE_BLEND_S
        dx, dz = x + dx * share - entity["x"], z + dz * share - entity["z"]
        # Different route tangents can put the new lane a few metres away.
        # Ease into it at walking speed, including after waiting in a queue.
        limit = abs(distance - entity["route_distance"]) + 1.25 * dt
        fraction = min(1.0, limit / max(math.hypot(dx, dz), 1e-9))
        return entity["x"] + dx * fraction, entity["z"] + dz * fraction

    def _update_traffic_lights(self) -> None:
        phase = self.simulation_time % 24.0
        for index, light in enumerate(self.traffic_lights):
            light["state"] = "green" if (phase + index * 6) % 24 < 12 else "red"

    def _signal_is_red(self, road_id: Optional[str]) -> bool:
        return any(light.get("crosswalk_id") == road_id and light.get("state") == "red" for light in self.traffic_lights)

    def _update_spatial_state(self, entity: Dict, path: GraphPath, segment: int) -> None:
        segment = min(max(0, segment), max(0, len(path.segment_lengths) - 1))
        entity["current_segment"] = segment
        entity["road_id"] = path.road_ids[min(segment, len(path.road_ids) - 1)] if path.road_ids else None
        entity["edge_kind"] = path.edge_kinds[min(segment, len(path.edge_kinds) - 1)] if path.edge_kinds else None
        entity["current_edge"] = path.segment_edge_ids[min(segment, len(path.segment_edge_ids) - 1)] if path.segment_edge_ids else None
        if entity.get("current_edge") and hasattr(self, "visited_edges"):
            self.visited_edges[entity["type"]].add(entity["current_edge"])
        index = getattr(self, "surface_index", None)
        entity["surface_class"] = index.classify(entity["x"], entity["z"]) if index is not None else None
        # a person on an estimated crossing (no CW polygon, no paint) is crossing too: cars yield as at a crosswalk
        entity["in_crosswalk"] = (
            entity["edge_kind"] == "crosswalk" or str(entity.get("road_id")).startswith("CW_")
            or (entity["type"] == "person" and entity["surface_class"] == "crossing_estimated")
        )
        entity["in_risk_zone"] = entity.get("road_id") in self.risk_zone_ids
        entity["current_position"] = [round(entity["x"], 3), 0.0, round(entity["z"], 3)]
        entity["previous_position"] = [round(entity["previous_x"], 3), 0.0, round(entity["previous_z"], 3)]
        if entity["type"] == "person":
            if entity.get("trip_status") == "DWELLING":
                pedestrian_state = "DWELLING"
            elif entity.get("jaywalking") and entity.get("edge_kind") == "road":
                pedestrian_state = "JAYWALKING"
            elif entity["in_crosswalk"] and entity.get("speed", 0) < 0.08:
                pedestrian_state = "WAITING_CROSSWALK"
            elif entity["in_crosswalk"]:
                pedestrian_state = "CROSSING"
            elif entity.get("route_progress", 0) > 0.9 and self.graph.poi(entity["destination"]).get("kind") == "building":
                pedestrian_state = "ENTERING_BUILDING"
            elif entity.get("route_progress", 0) < 0.1 and self.graph.poi(entity["origin"]).get("kind") == "building":
                pedestrian_state = "LEAVING_BUILDING"
            else:
                pedestrian_state = "WALKING"
            entity["pedestrian_state"] = pedestrian_state

    def _base_target(self, entity: Dict, path: GraphPath) -> float:
        segment = min(entity["current_segment"], len(path.speed_limits) - 1)
        target = min(float(entity["desired_speed"]), path.speed_limits[segment] if path.speed_limits else float(entity["desired_speed"]))
        remaining_segment = path.cumulative_lengths[segment + 1] - float(entity["route_distance"])
        if remaining_segment < 10 and self.graph.turn_angle(path, segment) > 35:
            target *= max(0.35, remaining_segment / 10)
        if entity["edge_kind"] == "crosswalk":
            target *= 0.55 if entity["type"] != "person" else 0.9
            if entity["type"] == "person" and self._signal_is_red(entity.get("road_id")) and not entity.get("jaywalking"):
                target = 0.0
        if self.weather.get("rain"):
            target *= {"car": 0.82, "person": 0.9, "scooter": 0.65}[entity["type"]]
        if entity["type"] == "scooter" and float(self.weather.get("wind_speed", 0) or 0) >= 8:
            target *= 0.65
        return max(0.0, target)

    def _queued_route(self, entity: Dict) -> Optional[GraphPath]:
        aid, kind = entity["id"], entity["type"]
        old = self.paths[aid]
        blocked = self.restrictions.blocked[kind]
        if not blocked or blocked.isdisjoint(old.edge_ids):
            self.queued_blocks.pop(aid, None)
            return old
        if self.queued_blocks.get(aid) == blocked:
            return None
        destinations = [old.destination]
        if kind == "car":
            destinations.extend(gate for gate in self.parking.destinations if gate not in (old.origin, old.destination))
        for destination in destinations:
            try:
                if kind == "person" and self.walkways is not None:
                    path = self.walkways.path(old.origin, destination, self.random, blocked, True)
                else:
                    path = self.graph.shortest_path(old.origin, destination, kind, blocked_edges=blocked)
            except (ValueError, NoOpenSidewalk):
                continue
            if kind == "car":
                self.parking.release_rerouted(aid, old.destination, path.destination)
            self.paths[aid] = path
            self.planned_edges[kind].update(path.edge_ids)
            entity.update(origin=path.origin, destination=path.destination, route_id=path.path_id,
                          current_route=path.path_id, destination_external=bool(self.graph.poi(path.destination).get("external")))
            self.queued_blocks.pop(aid, None)
            return path
        # Reconsider the origin when a closure changes, without doing a graph
        # search every tick for a trip that cannot enter the road network.
        self.queued_blocks[aid] = blocked
        return None

    def _advance_dwellers(self, dt: float, occupancy: TrafficOccupancy) -> None:
        for entity in list(self.entities.values()):
            if entity.get("trip_status") == "QUEUED":
                path = self._queued_route(entity)
                if path is not None:
                    self._admit(entity, path, 0.0, occupancy)
                continue
            if entity.get("trip_status") != "DWELLING":
                continue
            entity["dwell_remaining"] = max(0.0, float(entity["dwell_remaining"]) - dt)
            if entity["dwell_remaining"] > 0:
                continue
            try:
                path = self.trip_manager.next_trip(entity, self.simulation_time, self.scenario_name)
                if entity["type"] == "car":
                    path = self.parking.route_car(entity, path, self.restrictions.blocked["car"])
            except (NoOpenSidewalk, NoLegalParkingRoute):
                entity.update(trip_status="DWELLING", state="DWELLING", visible=False, dwell_remaining=3.0)
                continue
            self.paths[entity["id"]] = path
            self.planned_edges[entity["type"]].update(path.edge_ids)
            entity["desired_speed"] = self.trip_manager.desired_speed(entity["type"], path, self.scenario) * entity["behavior_profile"]["desired_speed_factor"]
            entity["speed"] = 0.0
            self._admit(entity, path, 0.0, occupancy)

    def _schedule_replacement(self, entity_type: str) -> None:
        self.pending_spawns.append({"type": entity_type, "at": self.simulation_time + self.random.uniform(1.0, 5.0)})

    def _process_demand(self, occupancy: TrafficOccupancy) -> None:
        for request in list(self.pending_spawns):
            if request["at"] <= self.simulation_time:
                try:
                    entity = self._new_entity(request["type"])
                except (NoOpenSidewalk, NoLegalParkingRoute):
                    request["at"] = self.simulation_time + 3
                    continue
                self._admit(entity, self.paths[entity["id"]], 0.0, occupancy)
                self.entities[entity["id"]] = entity
                self.pending_spawns.remove(request)

        # Time profiles change the desired active population gradually. This
        # preserves user-provided scenario counts as the calibration baseline.
        for entity_type, base in self.base_counts.items():
            target = max(0, int(round(base * self.od.target_factor(entity_type, self.simulation_time, self.scenario_name))))
            current = sum(entity.get("active") and entity["type"] == entity_type for entity in self.entities.values())
            pending = sum(request["type"] == entity_type for request in self.pending_spawns)
            if current + pending < target and not pending:
                self._schedule_replacement(entity_type)

    def _update_predictions(self, entities: List[Dict]) -> None:
        for entity in entities:
            path = self.paths.get(entity["id"])
            if not path:
                entity["_predicted_trajectory"] = []
                continue
            entity["_predicted_trajectory"] = self.graph.predict_trajectory(
                path,
                float(entity.get("route_distance", 0)),
                float(entity.get("speed", 0)),
                self.risk_engine.prediction_horizon,
                self.risk_engine.prediction_step,
                entity["type"],
            )

    def _available_pose(self, entity: Dict, path: GraphPath, distance: float, dt: float,
                        occupancy: TrafficOccupancy) -> Optional[Tuple[float, float, float, int]]:
        x, z, heading, segment = self._route_pose(entity, path, distance)
        x, z = self._with_reroute_blend(entity, x, z, distance, dt)
        if entity["type"] != "car":
            delta = (heading - entity["heading"] + 180) % 360 - 180
            heading = (entity["heading"] + delta * min(1.0, dt * 4.0)) % 360
        if entity["type"] == "person" and self.walkways is not None:
            crossed = path.segment_edge_ids[entity["current_segment"]:segment + 1]
            if any(edge != entity["current_edge"] and edge in self.restrictions.blocked["person"] for edge in crossed):
                return None
            if not self.walkways.allows_move(entity["x"], entity["z"], x, z):
                return None
        return (x, z, heading, segment) if occupancy.allows(entity, x, z, heading) else None

    def _advance_safely(self, entity: Dict, path: GraphPath, dt: float, occupancy: TrafficOccupancy) -> Tuple[int, float]:
        start = entity["route_distance"]
        if (dt > 0 and entity["type"] in {"car", "scooter"}
                and path.edge_kinds[entity["current_segment"]] in {"allowed_road", "vehicle_lane"}
                and entity["current_edge"] not in self.restrictions.blocked[entity["type"]]):
            retreat = self.junction_flow.retreat_target(entity, self.simulation_time, dt)
            if retreat is not None:
                pose = self._available_pose(entity, path, retreat, dt, occupancy)
                if pose is None:
                    entity.update(speed=0.0, interaction_state="BRAKING")
                    return entity["current_segment"], 0.0
                x, z, heading, segment = pose
                occupancy.reserve(entity, x, z, heading)
                travelled = start - retreat
                entity.update(x=x, z=z, heading=heading, route_distance=retreat,
                              speed=travelled / dt, interaction_state="AVOIDING")
                return segment, travelled
        distance = min(path.total_length, start + entity["speed"] * dt)
        pose = self._available_pose(entity, path, distance, dt, occupancy)
        if pose is None:
            # Accept as much of the step as fits, e.g. up to the back of a queue.
            low, high = start, distance
            for _ in range(8):
                if high - low < .015:
                    break
                middle = (low + high) / 2
                candidate = self._available_pose(entity, path, middle, dt, occupancy)
                if candidate is None:
                    high = middle
                else:
                    low, pose = middle, candidate
            distance = low
            entity.update(speed=(distance-start)/max(dt, 1e-9), interaction_state="BRAKING")
        if pose is None:
            return entity["current_segment"], 0.0
        x, z, heading, segment = pose
        occupancy.reserve(entity, x, z, heading)
        entity.update(x=x, z=z, heading=heading, route_distance=distance)
        return segment, distance-start

    def step(self, delta_time: float) -> None:
        if self.status != "running":
            self.last_step_events = []
            return
        dt = max(0.0, min(float(delta_time), 1.0)) * self.speed_multiplier
        self.simulation_time += dt
        self._update_traffic_lights()
        occupancy = TrafficOccupancy(self.entities.values())
        accident = self.incidents.advance(
            self.simulation_time, self.base_counts["car"], self.restrictions.blocked["car"], occupancy,
            enabled=bool(self.scenario.get("risk_events_enabled", True)),
        )
        self.parking.departures(self, self.simulation_time)
        self._advance_dwellers(dt, occupancy)

        moving = [entity for entity in self.entities.values() if entity.get("active") and entity.get("trip_status") == "MOVING"]
        base_targets = {entity["id"]: self._base_target(entity, self.paths[entity["id"]]) for entity in moving}
        self._update_predictions(moving)
        targets = self.interactions.speed_constraints(moving, base_targets)
        yield_distances = self.junction_flow.update(self.graph, self.parking, moving, self.paths)
        despawned: List[str] = []
        for entity in moving:
            path = self.paths[entity["id"]]
            target = targets[entity["id"]]
            previous_speed = float(entity["speed"])
            if target >= previous_speed:
                limit = float(entity["behavior_profile"]["max_acceleration"])
            elif target <= 0.05 and entity.get("interaction_state") in {"BRAKING", "AVOIDING", "CONFLICT"}:
                limit = float(entity["behavior_profile"].get("emergency_deceleration", entity["behavior_profile"]["comfortable_deceleration"]))
            else:
                limit = float(entity["behavior_profile"]["comfortable_deceleration"])
            speed_delta = max(-limit * dt, min(limit * dt, target - previous_speed))
            entity["speed"] = max(0.0, previous_speed + speed_delta)
            if entity["id"] in yield_distances and dt > 0:
                remaining = max(0.0, yield_distances[entity["id"]] - entity["route_distance"])
                entity["speed"] = min(entity["speed"], remaining / dt)
            entity["previous_x"], entity["previous_y"], entity["previous_z"] = entity["x"], entity["y"], entity["z"]
            segment, travelled = self._advance_safely(entity, path, dt, occupancy)
            entity["acceleration"] = (entity["speed"] - previous_speed) / max(dt, 1e-9)
            entity["route_progress"] = entity["route_distance"] / max(path.total_length, 1e-9)
            self._update_spatial_state(entity, path, segment)
            self.road_admission.advance(entity["id"], entity["route_distance"])
            if entity["type"] == "car":
                self.parking.update_exit(entity)
            if entity["speed"] < 0.08:
                entity["state"] = "WAITING" if entity["type"] == "person" else "STOPPED"
            elif entity.get("interaction_state") in {"BRAKING", "AVOIDING", "CONFLICT"}:
                entity["state"] = entity["interaction_state"]
            elif entity.get("wrong_way"):
                entity["state"] = "WRONG_WAY"
            elif entity.get("emergency"):
                entity["state"] = "EMERGENCY"
            else:
                entity["state"] = "MOVING"
            self.statistics_manager.update_motion(
                entity, travelled, dt, self.risk_engine.hard_braking_threshold,
                path.speed_limits[min(segment, len(path.speed_limits) - 1)] if path.speed_limits else math.inf,
                self.simulation_time,
            )
            self.statistics_manager.sample(entity, self.simulation_time)
            if entity["route_distance"] >= path.total_length - 1e-6:
                if "_reroute_blend" in entity:
                    end_x, end_z, _, _ = self._route_pose(entity, path, path.total_length)
                    if math.hypot(entity["x"] - end_x, entity["z"] - end_z) > .01:
                        continue
                    del entity["_reroute_blend"]
                if entity["type"] == "car" and path.destination in self.parking.bays:
                    if self.parking.arrive(entity, self.simulation_time):
                        self.statistics_manager.complete_trip(entity, self.simulation_time)
                        self.road_admission.finish(entity["id"])
                    continue
                self.statistics_manager.complete_trip(entity, self.simulation_time)
                self.road_admission.finish(entity["id"])
                result = self.trip_manager.arrive(entity, self.simulation_time)
                self._update_spatial_state(entity, path, segment)
                if result == "despawn":
                    despawned.append(entity["id"])
                    self._schedule_replacement(entity["type"])

        self._update_predictions([entity for entity in moving if entity.get("active")])
        self.conflict_areas.update(self.entities.values(), self.simulation_time)
        self.last_step_events = self.risk_engine.evaluate(
            (entity for entity in self.entities.values() if entity.get("visible")),
            self.simulation_time,
            enabled=bool(self.scenario.get("risk_events_enabled", True)),
        )
        if accident:
            self.risk_engine.events.append(accident)
            self.last_step_events.append(accident)
        self.statistics_manager.record_events(self.last_step_events, self.entities, dt, self.simulation_time)
        for entity_id in despawned:
            self.entities.pop(entity_id, None)
            self.paths.pop(entity_id, None)
        self._process_demand(occupancy)

    def statistics(self) -> Dict:
        expanded = self.statistics_manager.aggregate(self.entities.values())
        flat = {
            "car_count": expanded["active_agents"]["car"],
            "person_count": expanded["active_agents"]["person"],
            "scooter_count": expanded["active_agents"]["scooter"],
            "normal_count": 0,
            "caution_count": 0,
            "warning_count": 0,
            "danger_count": 0,
        }
        for entity in self.entities.values():
            if entity.get("active"):
                flat[f"{entity.get('risk_level', 'normal')}_count"] += 1
        coverage = {}
        for agent_type in ("car", "person", "scooter"):
            total = sum(agent_type in edge.allowed_types for edge in self.graph.edges.values())
            coverage[agent_type] = {
                "visited_edges": len(self.visited_edges[agent_type]),
                "planned_edges": len(self.planned_edges[agent_type]),
                "routable_edges": total,
                "visited_percent": round(100 * len(self.visited_edges[agent_type]) / max(total, 1), 2),
                "planned_percent": round(100 * len(self.planned_edges[agent_type]) / max(total, 1), 2),
            }
        return {
            **flat,
            **expanded,
            "current_risks": len(self.last_step_events),
            "parking_by_building": self.parking.counts(),
            "network_runtime": dict(self.network_runtime),
            "network_coverage": coverage,
            "network_provenance": self.network_provenance,
            "spatial_broad_phase": {
                "interaction_candidates": self.interactions.spatial_index.last_candidate_count,
                "interaction_pairs": self.interactions.spatial_index.last_pair_count,
                **self.risk_engine.last_broad_phase,
            },
        }

    def entity_list(self) -> List[Dict]:
        excluded = {"desired_speed", "route_distance", "braking_last_step", "hard_braking_last_step", "destination_external", "_predicted_trajectory", "_reroute_blend"}
        return [
            {key: value for key, value in entity.items() if key not in excluded}
            for entity in self.entities.values()
            if entity.get("active") and entity.get("visible", True)
        ]

    def agent_detail(self, agent_id: str) -> Dict:
        try:
            entity = self.entities[agent_id]
        except KeyError as exc:
            raise KeyError(f"알 수 없는 Agent입니다: {agent_id}") from exc
        origin = self.graph.poi(entity["origin"])
        destination = self.graph.poi(entity["destination"])
        related = [event for event in self.risk_engine.recent_events(200) if agent_id in event.get("object_ids", ())]
        return {
            **{key: value for key, value in entity.items() if key not in {"desired_speed", "route_distance", "_predicted_trajectory", "_reroute_blend"}},
            "origin_name": origin.get("name", entity["origin"]),
            "destination_name": destination.get("name", entity["destination"]),
            "trajectory": self.statistics_manager.trajectory(agent_id),
            "recent_risk_events": related[:20],
            "current_ttc": next((event.get("ttc") for event in related if event.get("ttc") is not None), None),
        }

    @property
    def guide(self) -> GuideNetwork:
        # built on the first guidance request (a fraction of a second), not at every engine start
        if self._guide is None:
            self._guide = build_guide_network(self.graph)
        return self._guide

    def _guide_anchor(self, poi_id: Optional[str], x: float, z: float) -> Tuple[str, float]:
        """Guide junction for a building point: its surveyed entrance when the network has one, else the nearest junction."""
        poi = self.graph.pois.get(poi_id or "")
        if poi and "person" in poi.get("allowed_types", ()):
            entrance = self.graph.nodes[self.graph.anchor_node(poi_id, "person")]
            node_id, _ = self.guide.snap(float(entrance["x"]), float(entrance["z"]))
        else:
            node_id, _ = self.guide.snap(x, z)
        node = self.guide.graph.nodes[node_id]
        return node_id, math.hypot(float(node["x"]) - x, float(node["z"]) - z)

    def building_route(self, start: Tuple[float, float], end: Tuple[float, float], start_id: Optional[str] = None, end_id: Optional[str] = None) -> Dict:
        """One route between two points (building anchors), avoiding links closed to every mode that may use them."""
        if math.dist(start, end) < 1.0:
            raise RouteRequestError("출발지와 도착지가 같습니다.")
        origin, origin_snap = self._guide_anchor(start_id, *start)
        destination, destination_snap = self._guide_anchor(end_id, *end)
        if max(origin_snap, destination_snap) > GUIDE_MAX_SNAP_M:
            raise RouteRequestError("캠퍼스 경로망에서 너무 먼 위치입니다.")
        blocked = self.restrictions.blocked
        # a link stays open while any mode that may use it still can (a vehicles-only closure leaves the pavement open)
        closed = {
            edge_id for edge_id in blocked["person"] | blocked["car"]
            if all(edge_id in blocked[kind] for kind in SOURCE_TYPES if kind in self.graph.edges[edge_id].allowed_types)
        }
        steps = [] if origin == destination else self.guide.graph.find_route(origin, destination, GUIDE_TYPE, blocked_edges=self.guide.closed(closed))
        if steps is None:
            raise RouteNotFound("두 건물을 잇는 경로가 없습니다.")
        node = self.guide.graph.nodes[origin]
        points = [tuple(start), (float(node["x"]), float(node["z"]))]
        for step in steps:
            points.extend(step.points)
        points.append(tuple(end))
        deduped = [points[0]]
        for point in points[1:]:
            if math.dist(point, deduped[-1]) > 0.05:
                deduped.append(point)
        length = sum(math.dist(a, b) for a, b in zip(deduped, deduped[1:]))
        return {
            "points": [[round(x, 2), round(z, 2)] for x, z in deduped],
            "length_m": round(length, 1),
            "walking_minutes": max(1, round(length / GUIDE_WALK_SPEED_MPS / 60)),
            "estimated": True,
            "basis": "캠퍼스 보행·차량 경로망 기준 추정 경로, 도보 1.3 m/s 가정",
            "from": {"node_id": origin, "snap_m": round(origin_snap, 1)},
            "to": {"node_id": destination, "snap_m": round(destination_snap, 1)},
            "edge_ids": [step.edge.edge_id for step in steps],
        }

    def risk_event_detail(self, event_id: str) -> Dict:
        try:
            return next(event for event in self.risk_engine.events if event.get("event_id") == event_id)
        except StopIteration as exc:
            raise KeyError(f"알 수 없는 Risk Event입니다: {event_id}") from exc

    def snapshot(self) -> Dict:
        return {
            "type": "simulation_update",
            "scenario": self.scenario_name,
            "configured_counts": dict(self.base_counts),
            "simulation_time": round(self.simulation_time, 2),
            "status": self.status,
            "entities": self.entity_list(),
            "risk_events": self.last_step_events,
            "scheduled_incident": self.incidents.snapshot(),
            "statistics": self.statistics(),
            "traffic_lights": [dict(light) for light in self.traffic_lights],
            "weather": dict(self.weather),
            "demand_profile": self.od.profile(self.simulation_time, self.scenario_name)["name"],
            "timeline": self.statistics_manager.timeline(50),
        }
