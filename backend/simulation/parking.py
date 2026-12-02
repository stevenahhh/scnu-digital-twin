"""Visible parking at the model's painted bays. Positions use the traffic graph's metre frame."""
from __future__ import annotations

import math
import random
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, AbstractSet

try:
    from .clearance import TrafficOccupancy
    from .data_loader import load_json
    from .mobility_graph import GraphEdge, GraphPath, MobilityGraph
    from .polygon_index import PolygonIndex
except ImportError:
    from clearance import TrafficOccupancy
    from data_loader import load_json
    from mobility_graph import GraphEdge, GraphPath, MobilityGraph
    from polygon_index import PolygonIndex

if TYPE_CHECKING:
    from .simulation_engine import SimulationEngine


@dataclass(frozen=True, slots=True)
class Bay:
    poi: str
    building: str
    x: float
    z: float
    heading: float
    mouth_distance: float
    footprint: tuple[tuple[float, float], ...]

    def fits(self, x: float, z: float, heading: float, dimensions: dict) -> bool:
        length, width = dimensions.get("length", 0), dimensions.get("width", 0)
        if not (length > 0 and width > 0):
            return False
        sn, cs = math.sin(math.radians(heading)), math.cos(math.radians(heading))
        # Inset the body from the painted boundary, including angled stalls.
        side = self.footprint[1]
        turn = ((side[0] - self.footprint[0][0]) * (self.footprint[2][1] - side[1])
                - (side[1] - self.footprint[0][1]) * (self.footprint[2][0] - side[0]))
        winding = 1 if turn > 0 else -1
        for a, b in zip(self.footprint, self.footprint[1:] + self.footprint[:1]):
            dx, dz = b[0] - a[0], b[1] - a[1]
            # Minimum signed distance to the edge over all four corners.
            centre = winding * (dx * (z - a[1]) - dz * (x - a[0]))
            extent = abs(dx * cs - dz * sn) * length / 2 + abs(dx * sn + dz * cs) * width / 2
            if centre - extent < .06 * math.hypot(dx, dz):
                return False
        return True


class NoLegalParkingRoute(LookupError):
    """Neither a legal painted stall nor an external exit can be reached."""


class CampusParking:
    def __init__(self, graph: MobilityGraph, surface: PolygonIndex | None, data_dir: Path, rng: random.Random) -> None:
        self.graph = graph
        self.rng = rng
        self.bays: dict[str, Bay] = {}
        self.capacity: dict[str, int] = {}
        self.connected: Counter[str] = Counter()
        self.destinations = [poi["poi_id"] for poi in graph.pois_for("car") if poi["external"]]
        self.reset()
        catalogue = data_dir / "parking_bays.json"
        if not catalogue.exists() or surface is None:
            return
        records = load_json(catalogue)
        self.capacity = records["capacities"]
        for record in records["bays"]:
            access = record["node"]
            if (len(record.get("footprint", ())) != 4 or access not in graph.nodes
                    or not any("car" in e.allowed_types for _, e, _ in graph.adjacency[access])):
                continue
            poi = "BAY/" + record["id"]
            node = graph.nodes[access]
            start = (node["x"], node["z"])
            centre, aisle = tuple(record["centre"]), tuple(record["aisle"])
            points = tuple(dict.fromkeys([start, *map(tuple, record.get("via", [])), aisle, centre]))
            length = sum(math.dist(a,b) for a,b in zip(points,points[1:]))
            roads = tuple(record.get("roadIds", ()))
            link = GraphEdge("BAY_LINK/"+record["id"], access, poi, "parking_connection", ("car",),
                             1.65, roads, points, length, derived=False, estimated=True)
            graph.edges[link.edge_id] = link
            graph.nodes[poi] = {"id": poi, "x": centre[0], "z": centre[1], "kind": "parking"}
            graph.adjacency[access].append((poi,link,False))
            graph.adjacency[poi] = [(access,link,True)]
            # Exclude bays from general OD picks. Only the reservation book may allocate one.
            graph.pois[poi] = {"poi_id":poi, "name":record["building"]+" 주차면", "kind":"parking_bay",
                               "allowed_types":["car"], "external":False, "node_id":poi}
            dx,dz = centre[0]-aisle[0],centre[1]-aisle[1]
            self.bays[poi] = Bay(poi,record["building"],*centre,math.degrees(math.atan2(dx,dz))%360,math.hypot(dx,dz),
                                 tuple(tuple(point) for point in record["footprint"]))
            self.connected[record["building"]] += 1

    def reset(self) -> None:
        self.reserved: dict[str,str] = {}
        self.occupied: dict[str,str] = {}
        self._exits: dict[str, tuple[AbstractSet[str], list[GraphPath], float]] = {}

    def release_rerouted(self, car_id: str, old_destination: str, new_destination: str) -> None:
        if (old_destination != new_destination and self.reserved.get(old_destination) == car_id
                and old_destination not in self.occupied):
            self.reserved.pop(old_destination)

    def counts(self) -> dict[str,dict[str,int]]:
        totals = {building: {"capacity": count, "occupied": 0, "connected_capacity": self.connected[building]}
                  for building, count in self.capacity.items()}
        for poi in self.occupied:
            totals[self.bays[poi].building]["occupied"] += 1
        return totals

    def _free(self, car_id: str) -> list[Bay]:
        bays = [bay for bay in self.bays.values()
                if self.reserved.get(bay.poi,car_id)==car_id and self.occupied.get(bay.poi,car_id)==car_id]
        self.rng.shuffle(bays)
        return bays

    def _plan(self, origin: str, destination: str, blocked: AbstractSet[str]) -> GraphPath | None:
        try:
            return self.graph.shortest_path(origin,destination,"car",blocked_edges=blocked)
        except ValueError:
            return None

    @staticmethod
    def _set_path(car: dict, path: GraphPath) -> None:
        car.update(origin=path.origin,destination=path.destination,current_route=path.path_id,route_id=path.path_id)

    def route_car(self, car: dict, original: GraphPath, blocked: AbstractSet[str]) -> GraphPath:
        if not self.capacity or self.graph.poi(original.destination)["kind"]!="parking":
            return original
        for bay in self._free(car["id"]):
            if not bay.fits(bay.x, bay.z, bay.heading, car["dimensions"]):
                continue
            path = self._plan(original.origin,bay.poi,blocked)
            if path:
                self.reserved[bay.poi]=car["id"]
                self._set_path(car,path)
                return path
        # A full or unreachable lot cannot accept another car. Continue towards an open exit.
        for exit_id in self.destinations:
            if exit_id!=original.origin:
                path=self._plan(original.origin,exit_id,blocked)
                if path:
                    self._set_path(car,path)
                    car["destination_external"]=True
                    return path
        raise NoLegalParkingRoute(original.origin)

    def arrival_distance(self,path: GraphPath) -> float | None:
        bay=self.bays.get(path.destination)
        return max(0,path.total_length-bay.mouth_distance-3.0) if bay else None

    def seed(self, car: dict, occupancy: TrafficOccupancy, now: float, paths: dict[str,GraphPath],
             blocked: AbstractSet[str] = frozenset()) -> bool:
        current=self.bays.get(car["destination"])
        candidates=self._free(car["id"])
        if current:
            candidates=[current,*[bay for bay in candidates if bay!=current]]
        for bay in candidates:
            if not bay.fits(bay.x, bay.z, bay.heading, car["dimensions"]):
                continue
            if not occupancy.allows(car,bay.x,bay.z,bay.heading,spawn=True):
                continue
            path=paths[car["id"]] if current==bay else self._plan(car["origin"],bay.poi,blocked)
            if path is None:
                continue
            if current and current!=bay:
                self.reserved.pop(current.poi,None)
            self.reserved[bay.poi]=car["id"]
            paths[car["id"]]=path
            self._set_path(car,path)
            car.update(x=bay.x,z=bay.z,previous_x=bay.x,previous_z=bay.z,heading=bay.heading,
                       current_position=[bay.x,0,bay.z],previous_position=[bay.x,0,bay.z],
                       route_distance=path.total_length,route_progress=1.,current_segment=len(path.segment_lengths)-1,
                       current_edge=path.edge_ids[-1],edge_kind="parking_connection",road_id=None,
                       destination_external=False,surface_class="lot")
            occupancy.reserve(car,bay.x,bay.z,bay.heading,spawn=True)
            self.arrive(car,now)
            # Stagger existing cars' remaining time: longer visits keep some bays occupied
            # while the short stays leave and the first incoming traffic takes their place.
            if len(self.occupied) % 6 == 0:
                car["dwell_time"] = car["dwell_remaining"] = self.rng.uniform(2700, 4500)
            elif len(self.occupied) % 3 == 0:
                car["dwell_time"]=car["dwell_remaining"]=self.rng.uniform(180,300)
            return True
        return False

    def arrive(self, car: dict, now: float) -> bool:
        bay=self.bays.get(car["destination"])
        if (bay is None or self.reserved.get(bay.poi)!=car["id"]
                or math.hypot(car["x"] - bay.x, car["z"] - bay.z) > .02
                or abs((car["heading"] - bay.heading + 180) % 360 - 180) > 2
                or not bay.fits(car["x"], car["z"], car["heading"], car["dimensions"])):
            return False
        self.occupied[bay.poi]=car["id"]
        dwell=self.rng.uniform(20,45)
        car.update(trip_status="PARKED",state="PARKED",speed=0.,acceleration=0.,active=True,visible=True,
                   arrival_time=now,dwell_time=dwell,dwell_remaining=dwell,parking_bay=bay.poi,
                   parking_building=bay.building)
        return True

    def departures(self, engine: SimulationEngine, now: float) -> None:
        for poi,car_id in tuple(self.occupied.items()):
            car=engine.entities[car_id]
            if car["trip_status"]!="PARKED":
                continue
            car["dwell_remaining"]=max(0.,car["arrival_time"]+car["dwell_time"]-now)
            if car["dwell_remaining"]>0:
                continue
            blocked = engine.restrictions.blocked["car"]
            cached = self._exits.get(car_id)
            if cached is not None and cached[0] == blocked:
                _, exits, retry_at = cached
                if not exits or now < retry_at:
                    continue
            else:
                exits = [p for dest in self.destinations if (p := self._plan(poi, dest, blocked))]
                exits.sort(key=lambda p: p.total_length)
            path = next((p for p in exits if engine.road_admission.admit(car, p, 0.)), None)
            if path is None:
                self._exits[car_id] = (blocked, exits, now + 3)
                continue
            self._exits.pop(car_id, None)
            engine.trip_manager.counter+=1
            car.update(trip_id=f"trip_{engine.trip_manager.counter:06d}",trip_start_time=now,trip_status="MOVING",
                       state="MOVING",speed=0.,route_distance=0.,route_progress=0.,current_segment=0,
                       current_edge=path.edge_ids[0],destination_external=True,arrival_time=None)
            self._set_path(car,path)
            engine.paths[car_id]=path
            engine.planned_edges["car"].update(path.edge_ids)
            car["desired_speed"]=engine.trip_manager.desired_speed("car",path,engine.scenario)*car["behavior_profile"]["desired_speed_factor"]

    def maneuver_pose(self,path: GraphPath,distance: float,x: float,z: float,heading: float,segment: int) -> tuple[float,float,float]:
        if not path.segment_edge_ids[segment].startswith("BAY_LINK/"):
            return x,z,heading
        # The parking endpoint is the centre of the drawn stall, not an axle point.
        x,z,_,_=self.graph.interpolate(path,distance,"car")
        arrival = self.bays.get(path.destination)
        if arrival and path.total_length - distance <= arrival.mouth_distance:
            remaining = (path.total_length - distance) / arrival.mouth_distance
            heading = (arrival.heading + ((heading - arrival.heading + 180) % 360 - 180) * remaining) % 360
        bay=self.bays.get(path.origin)
        if bay and distance<bay.mouth_distance+3:
            # Reverse with the same orientation as the parked car, then align with the access aisle.
            turn=min(1.,max(0.,(distance-bay.mouth_distance+.5)/3.5))
            heading=(bay.heading+((heading-bay.heading+180)%360-180)*turn)%360
        return x,z,heading

    def update_exit(self,car: dict) -> None:
        poi=car.get("parking_bay")
        if poi is None or car["trip_status"]!="MOVING":
            return
        bay=self.bays[poi]
        if math.hypot(car["x"]-bay.x,car["z"]-bay.z)<4.75:
            return
        self.occupied.pop(poi,None)
        self.reserved.pop(poi,None)
        car.pop("parking_bay",None)
        car.pop("parking_building",None)
