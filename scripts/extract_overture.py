"""Extract a small Richmond snapshot from the public Overture release."""

import argparse
import json
from pathlib import Path

import duckdb


STATIC = Path(__file__).resolve().parents[1] / "dist"
STUDY = json.loads((STATIC / "study.json").read_text(encoding="utf-8"))
RELEASE = STUDY["release"]
BOUNDS = tuple(STUDY["bounds"])
CONTEXT_BOUNDS = tuple(STUDY["contextBounds"])
WEST, SOUTH, EAST, NORTH = BOUNDS
LOCATION = f"bbox.xmin BETWEEN {WEST} AND {EAST} AND bbox.ymin BETWEEN {SOUTH} AND {NORTH}"
DEST = STATIC / "data"
CONCEPTS = STUDY["concepts"].values()
BASIC = sorted(set(STUDY["activityCategories"]) | {tag for entry in CONCEPTS for tag in entry.get("basic", [])})
DETAIL = sorted({tag for entry in CONCEPTS for tag in entry.get("detail", [])})
CONTEXT_ROADS = ("motorway", "trunk", "primary", "secondary", "tertiary")
STUDY_ROADS = (*CONTEXT_ROADS, "residential", "unclassified")


def path(theme, kind):
    return f"s3://overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/*.parquet"


def write(name, value):
    out = DEST / name
    out.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{out.name}: {out.stat().st_size:,} bytes", flush=True)


def geometry(feature):
    """Round coordinates in decoded GeoJSON, including nested collections."""
    def round_coords(value):
        if isinstance(value, list):
            return [round_coords(item) for item in value]
        return round(value, 5)

    if feature["type"] == "GeometryCollection":
        return {"type": feature["type"], "geometries": [geometry(child) for child in feature["geometries"]]}
    return {"type": feature["type"], "coordinates": round_coords(feature["coordinates"])}


def extract_basemap(db, bounds, road_classes, road_tolerance, water_tolerance, minimum_water_area):
    """Clip roads and water to the requested bounds and simplify for display."""
    west, south, east, north = bounds
    overlaps = f"bbox.xmax >= {west} AND bbox.xmin <= {east} AND bbox.ymax >= {south} AND bbox.ymin <= {north}"
    clip = f"ST_MakeEnvelope({west}, {south}, {east}, {north})"
    roads = db.execute(f"""
        SELECT class, ST_AsGeoJSON(ST_Simplify(ST_Intersection(geometry, {clip}), ?))
        FROM read_parquet(?)
        WHERE {overlaps} AND subtype = 'road' AND class IN (SELECT unnest(?))
              AND ST_Intersects(geometry, {clip})
        ORDER BY class, id
    """, [road_tolerance, path("transportation", "segment"), list(road_classes)]).fetchall()
    water = db.execute(f"""
        SELECT ST_AsGeoJSON(ST_Simplify(ST_Intersection(geometry, {clip}), ?))
        FROM read_parquet(?)
        WHERE {overlaps} AND ST_Area(geometry) >= ? AND ST_Intersects(geometry, {clip})
        ORDER BY id
    """, [water_tolerance, path("base", "water"), minimum_water_area]).fetchall()
    return {
        "roads": [[kind, geometry(json.loads(geo))] for kind, geo in roads],
        "water": [geometry(json.loads(value)) for (value,) in water],
    }


def extract_context(db):
    """Extract display-only geography beyond the analysis area."""
    return {
        "bounds": CONTEXT_BOUNDS,
        **extract_basemap(db, CONTEXT_BOUNDS, CONTEXT_ROADS, 0.00006, 0.00008, 0.000008),
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    refresh = args.add_mutually_exclusive_group()
    refresh.add_argument("--places-only", action="store_true", help="Keep the current roads and water extract")
    refresh.add_argument("--context-only", action="store_true", help="Refresh only the regional roads and water")
    options = args.parse_args()
    DEST.mkdir(parents=True, exist_ok=True)
    with duckdb.connect() as db:
        db.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial")
        if options.context_only:
            basemap = json.loads((DEST / "basemap.json").read_text(encoding="utf-8"))
            if basemap["release"] != RELEASE:
                args.error("The existing basemap release differs. Rebuild the full snapshot.")
            basemap["context"] = extract_context(db)
            write("basemap.json", basemap)
            return
        places = db.execute(f"""
            SELECT id, names.primary, ST_X(geometry), ST_Y(geometry), basic_category,
                   taxonomy.primary, operating_status
            FROM read_parquet(?)
            WHERE {LOCATION} AND names.primary IS NOT NULL AND basic_category IS NOT NULL
                  AND (basic_category IN (SELECT unnest(?)) OR taxonomy.primary IN (SELECT unnest(?)))
            ORDER BY id
        """, [path("places", "place"), BASIC, DETAIL]).fetchall()
        write("places.json", {"release": RELEASE, "bounds": BOUNDS, "records": [
            [key, name, round(lon, 5), round(lat, 5), category, detail, status]
            for key, name, lon, lat, category, detail, status in places
        ]})

        if options.places_only:
            return
        write("basemap.json", {
            "release": RELEASE,
            **extract_basemap(db, BOUNDS, STUDY_ROADS, 0.000025, 0.000035, 0.000003),
            "context": extract_context(db),
        })


if __name__ == "__main__":
    main()
