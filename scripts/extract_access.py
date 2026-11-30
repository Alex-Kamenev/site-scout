"""Build comparable storefront catchments from Overture roads, Census, and GRTC."""

import csv
import hashlib
import heapq
import io
import json
from collections import defaultdict
from datetime import date
from math import cos, floor, hypot, radians
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
from zipfile import ZipFile

import duckdb

from extract_overture import RELEASE, path


DATA = Path(__file__).resolve().parents[1] / "dist" / "data"
BOUNDS = (-77.66, 37.40, -77.20, 37.74)
CENSUS = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Census2020/MapServer/10"
GRTC = "https://www.ridegrtc.com/wp-content/uploads/2025/02/gtfs.zip"
OVERTURE = "https://docs.overturemaps.org/guides/transportation/segments-and-connectors/"
AMTRAK = "https://www.amtrak.com/virginia/richmond"
SERVICE_DAY = date(2026, 12, 1)
NODES_PER_DEGREE = 250
WALK_MPH = 2.8
WALK_MINUTES, DRIVE_MINUTES, BUS_WALK_MINUTES = 15, 10, 6
SNAP_LIMIT_MI = 0.18
MILES_PER_LATITUDE = 69.05
MILES_PER_LONGITUDE = MILES_PER_LATITUDE * cos(radians(37.57))
SPEEDS = {"motorway": 45, "trunk": 35, "primary": 30, "secondary": 25, "tertiary": 22,
          "unclassified": 20, "residential": 17, "living_street": 12, "service": 10}
WALK_CLASSES = (SPEEDS.keys() - {"motorway", "trunk"}) | {"footway", "pedestrian", "path", "steps"}
MODES = {"walk": {"foot", "pedestrian"}, "drive": {"motor_vehicle", "motorcar", "car", "vehicle"}}
# Station positions from Census Geocoder for the two Amtrak addresses.
STATIONS = {"Main Street Station": (-77.42967, 37.53422), "Staples Mill Road": (-77.49789, 37.61607)}


def miles(first, second):
    """Approximate distance over the small, fixed study region."""
    return hypot((first[0] - second[0]) * MILES_PER_LONGITUDE, (first[1] - second[1]) * MILES_PER_LATITUDE)


def tile(point):
    return tuple(floor(value * NODES_PER_DEGREE) for value in point)


class Network:
    """Store reverse edges to measure inbound travel from each target."""

    def __init__(self, coordinates):
        self.coordinates = coordinates
        self.edges = defaultdict(list)
        self.tiles = defaultdict(set)

    def index(self):
        for node in self.edges.keys():
            self.tiles[tile(self.coordinates[node])].add(node)

    def add(self, start, end, minutes):
        self.edges[end].append((start, minutes))
        self.edges.setdefault(start, [])

    def snap(self, point):
        x, y = tile(point)
        candidates = ((miles(point, self.coordinates[node]), node)
                      for i in range(x - 1, x + 2) for j in range(y - 1, y + 2)
                      for node in self.tiles.get((i, j), ()))
        offset, node = min(candidates, default=(float("inf"), None))
        return None if offset > SNAP_LIMIT_MI else (node, offset * 60 / WALK_MPH)

    def travel_to(self, destination, minutes):
        target = self.snap(destination)
        if target is None:
            return {}
        node, approach = target
        costs = {node: approach}
        queue = [(approach, node)]
        while queue:
            time, node = heapq.heappop(queue)
            if time != costs[node]:
                continue
            for previous, travel in self.edges[node]:
                total = time + travel
                if total <= minutes and total < costs.get(previous, float("inf")):
                    costs[previous] = total
                    heapq.heappush(queue, (total, previous))
        return costs


def allowed(rules, mode, direction):
    """Exclude restricted edges conservatively for an ordinary customer."""
    for rule in rules or ():
        when = rule["when"] or {}
        if when.get("mode") and MODES[mode].isdisjoint(when["mode"]):
            continue
        if when.get("heading") and when["heading"] != direction:
            continue
        if rule["access_type"] == "denied" or when.get("recognized") or when.get("using"):
            return False
    return True


def load_networks():
    west, south, east, north = BOUNDS
    bounds = (west, east, south, north)
    overlap = "bbox.xmax >= ? AND bbox.xmin <= ? AND bbox.ymax >= ? AND bbox.ymin <= ?"
    with duckdb.connect() as db:
        db.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial")
        coordinates = {key: (lon, lat) for key, lon, lat in db.execute(
            f"SELECT id, ST_X(geometry), ST_Y(geometry) FROM read_parquet(?) WHERE {overlap}",
            [path("transportation", "connector"), *bounds],
        ).fetchall()}
        roads = db.execute(f"""
            SELECT class, connectors, access_restrictions,
                   ST_Length(ST_Transform(geometry, 'EPSG:4326', 'EPSG:26918', always_xy := true)) / 1609.344
            FROM read_parquet(?) WHERE {overlap} AND subtype = 'road'
              AND class IN (SELECT unnest(?)) AND len(connectors) >= 2
        """, [path("transportation", "segment"), *bounds, sorted(WALK_CLASSES | SPEEDS.keys())]).fetchall()
    networks = {mode: Network(coordinates) for mode in MODES}
    for kind, links, rules, length in roads:
        for first, second in zip(links, links[1:]):
            start, end = first["connector_id"], second["connector_id"]
            segment = length * (second["at"] - first["at"])
            if start == end or start not in coordinates or end not in coordinates or segment <= 0:
                continue
            for mode, speed in (("walk", WALK_MPH if kind in WALK_CLASSES else None), ("drive", SPEEDS.get(kind))):
                if speed is None:
                    continue
                minutes = segment * 60 / speed
                if allowed(rules, mode, "forward"):
                    networks[mode].add(start, end, minutes)
                if allowed(rules, mode, "backward"):
                    networks[mode].add(end, start, minutes)
    for network in networks.values():
        network.index()
        if len(network.edges) < 1000:
            raise ValueError("Routing extract is incomplete.")
    return networks


def census_blocks():
    """Read populated blocks in the catchment area and reject incomplete pages."""
    filters = {"where": "POP100>0", "geometry": ",".join(map(str, BOUNDS)), "inSR": 4326,
               "geometryType": "esriGeometryEnvelope", "spatialRel": "esriSpatialRelIntersects",
               "outFields": "GEOID,INTPTLON,INTPTLAT,POP100", "returnGeometry": "false",
               "f": "json", "resultRecordCount": 2000, "orderByFields": "OBJECTID"}
    blocks = {}
    offset = 0
    while offset < 50_000:
        with urlopen(f"{CENSUS}/query?{urlencode(filters | {'resultOffset': offset})}", timeout=30) as response:
            payload = json.load(response)
        rows = payload["features"]
        for feature in rows:
            row = feature["attributes"]
            key = row["GEOID"]
            point = (float(row["INTPTLON"]), float(row["INTPTLAT"]))
            count = int(row["POP100"])
            if key in blocks or count <= 0:
                raise ValueError("Invalid or repeated Census block.")
            blocks[key] = (point, count)
        if not payload.get("exceededTransferLimit"):
            if len(blocks) < 1000:
                raise ValueError("Population extract is incomplete.")
            return blocks.values()
        if not rows:
            break
        offset += len(rows)
    raise ValueError("Population extract exceeded the pagination limit.")


def bus_service():
    """Identify stops and routes active in the reference day's scheduled service."""
    with urlopen(GRTC, timeout=30) as response:
        payload = response.read(10_000_001)
    if len(payload) > 10_000_000:
        raise ValueError("GTFS download is too large.")
    focus = SERVICE_DAY.strftime("%Y%m%d")
    with ZipFile(io.BytesIO(payload)) as feed:
        def rows(name):
            member = feed.getinfo(f"{name}.txt")
            if member.file_size > 100_000_000:
                raise ValueError("GTFS entry is too large.")
            with feed.open(member) as stream:
                yield from csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig", newline=""))

        info = next(rows("feed_info"))
        if not info["feed_start_date"] <= focus <= info["feed_end_date"]:
            raise ValueError("Reference service day is outside the GTFS feed.")
        weekday = SERVICE_DAY.strftime("%A").lower()
        active = {row["service_id"] for row in rows("calendar")
                  if row[weekday] == "1" and row["start_date"] <= focus <= row["end_date"]}
        for row in rows("calendar_dates"):
            if row["date"] == focus:
                (active.add if row["exception_type"] == "1" else active.discard)(row["service_id"])
        routes = {row["route_id"] for row in rows("routes") if row["route_type"] == "3"}
        trips = {row["trip_id"]: row["route_id"] for row in rows("trips")
                 if row["service_id"] in active and row["route_id"] in routes}
        calls = defaultdict(set)
        for row in rows("stop_times"):
            trip = row["trip_id"]
            if trip in trips and row.get("pickup_type") != "1":
                calls[row["stop_id"]].add(trips[trip])
        stops = [(row["stop_name"], (float(row["stop_lon"]), float(row["stop_lat"])), calls[row["stop_id"]])
                 for row in rows("stops") if row["stop_id"] in calls]
    if len(stops) < 100:
        raise ValueError("Bus service extract is incomplete.")
    return stops, {"source": GRTC, "version": info["feed_version"], "serviceDate": SERVICE_DAY.isoformat(),
                   "zipSha256": hashlib.sha256(payload).hexdigest()}


def summarize(sites, networks, blocks, stops):
    """Reuse snapped origins and expose counts only for comparable catchments."""
    populations = {mode: [(offset, population) for point, population in blocks if (offset := network.snap(point))]
                   for mode, network in networks.items()}
    walk = networks["walk"]
    bus_origins = [(name, offset, routes) for name, point, routes in stops if (offset := walk.snap(point))]
    results = {}
    for site in sites:
        point = (site["longitude"], site["latitude"])
        walking = walk.travel_to(point, WALK_MINUTES)
        driving = networks["drive"].travel_to(point, DRIVE_MINUTES)
        counts = {mode: sum(population for (node, offset), population in populations[mode]
                            if times.get(node, float("inf")) + offset <= minutes) if times else None
                  for mode, times, minutes in (("walk", walking, WALK_MINUTES), ("drive", driving, DRIVE_MINUTES))}
        bus_routes = set()
        for _, (node, offset), routes in bus_origins:
            if walking.get(node, float("inf")) + offset <= BUS_WALK_MINUTES:
                bus_routes.update(routes)
        rail_miles, station = min((miles(point, coordinates), name) for name, coordinates in STATIONS.items())
        results[site["id"]] = {"walkResidents": counts["walk"], "driveResidents": counts["drive"],
                               "busRoutes": len(bus_routes), "railStation": station, "railMiles": round(rail_miles, 2)}
    return results


def main():
    sites = json.loads((DATA / "market.json").read_text(encoding="utf-8"))
    blocks = list(census_blocks())
    print(f"{len(blocks):,} populated Census blocks", flush=True)
    stops, transit = bus_service()
    print(f"{len(stops):,} bus stops with scheduled pickup", flush=True)
    networks = load_networks()
    results = summarize(sites["zones"] + sites["leases"], networks, blocks, stops)
    if any(item["walkResidents"] is None or item["driveResidents"] is None for item in results.values()):
        raise ValueError("A study point or storefront did not snap to both networks.")
    release = {"release": RELEASE, "populationYear": 2020, "walkMinutes": WALK_MINUTES, "driveMinutes": DRIVE_MINUTES,
               "busWalkMinutes": BUS_WALK_MINUTES, "censusSource": CENSUS, "networkSource": OVERTURE,
               "transit": transit, "railSource": AMTRAK, "sites": results}
    (DATA / "access.json").write_text(json.dumps(release, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Computed access for {len(results)} study points and storefronts.")


if __name__ == "__main__":
    main()
