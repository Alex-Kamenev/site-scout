"""Build a local 2025 VDOT traffic snapshot from the published ArcGIS layer."""

import json
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://services.arcgis.com/p5v98VHDX9Atv3l7/ArcGIS/rest/services/VDOT_Bidirectional_Traffic_Volume_2025/FeatureServer/0"
METHODOLOGY = "https://www.vdot.virginia.gov/doing-business/technical-guidance-and-support/traffic-operations/traffic-counts/description/"
YEAR = 2025
PAGE_SIZE = 500


def request(params):
    """Read one bounded JSON response from the fixed public data source."""
    url = f"{SOURCE}/query?{urlencode(params | {'f': 'json'})}"
    with urlopen(url, timeout=30) as response:
        if response.url != url:
            raise ValueError("Unexpected VDOT response URL")
        payload = response.read(8_000_001)
    if len(payload) > 8_000_000:
        raise ValueError("VDOT response exceeded the size limit")
    result = json.loads(payload)
    if "error" in result:
        raise ValueError(f"VDOT query failed: {result['error']}")
    return result


def clip_pair(first, last, bounds):
    """Clip a line to the map bounds using its interval along the two axes."""
    start, end = 0.0, 1.0
    for low, high, origin, target in zip(bounds[:2], bounds[2:], first, last):
        change = target - origin
        if not change:
            if not low <= origin <= high:
                return None
            continue
        entry, exit_ = sorted(((low - origin) / change, (high - origin) / change))
        start, end = max(start, entry), min(end, exit_)
    if start >= end:
        return None

    def point(fraction):
        return tuple(round(origin + fraction * (target - origin), 5) for origin, target in zip(first, last))

    return point(start), point(end)


def clip_paths(paths, bounds):
    """Retain disconnected visible pieces as separate lines."""
    visible = []
    for path in paths:
        current = []
        for first, last in zip(path, path[1:]):
            clipped = clip_pair(first[:2], last[:2], bounds)
            if not clipped or clipped[0] == clipped[1]:
                continue
            start, end = clipped
            if current and current[-1] == start:
                current.append(end)
            else:
                if current:
                    visible.append(current)
                current = [start, end]
        if current:
            visible.append(current)
    if len(visible) == 1:
        return {"type": "LineString", "coordinates": visible[0]}
    if visible:
        return {"type": "MultiLineString", "coordinates": visible}
    return None


def clean(value):
    return " ".join((value or "").split()) or None


def main():
    bounds = json.loads((ROOT / "dist/study.json").read_text(encoding="utf-8"))["bounds"]
    parameters = {
        "where": f"DATA_DATE >= DATE '{YEAR}-01-01' AND DATA_DATE < DATE '{YEAR + 1}-01-01' AND ADT > 0",
        "geometry": ",".join(map(str, bounds)),
        "geometryType": "esriGeometryEnvelope",
        "spatialRel": "esriSpatialRelIntersects",
        "inSR": 4326,
        "outSR": 4326,
    }
    total = request(parameters | {"returnCountOnly": "true"})["count"]
    if not 1 <= total <= 2_500:
        raise ValueError(f"Unexpected VDOT feature count: {total}")
    features = []
    for offset in range(0, total, PAGE_SIZE):
        page = request(parameters | {
            "outFields": "OBJECTID,DATA_DATE,ROUTE_COMMON_NAME,ROUTE_NAME,START_LABEL,END_LABEL,ADT,ADT_QUALITY",
            "orderByFields": "OBJECTID ASC",
            "resultOffset": offset,
            "resultRecordCount": PAGE_SIZE,
            "maxAllowableOffset": 0.000025,
            "returnM": "false",
        })
        features.extend(page["features"])
    if len(features) != total:
        raise ValueError(f"Incomplete VDOT snapshot: expected {total}, received {len(features)}")

    segments, ids = [], set()
    for feature in features:
        row = feature["attributes"]
        identifier = row["OBJECTID"]
        year = datetime.fromtimestamp(row["DATA_DATE"] / 1000, UTC).year
        quality = clean(row["ADT_QUALITY"])
        aadt = row["ADT"]
        if identifier in ids or year != YEAR or not 0 < aadt <= 500_000 or int(aadt) != aadt:
            raise ValueError(f"Unexpected VDOT record: {identifier}")
        ids.add(identifier)
        geometry = clip_paths(feature["geometry"]["paths"], bounds)
        if not geometry or quality == "X":
            continue
        segments.append({
            "id": identifier,
            "name": clean(row["ROUTE_COMMON_NAME"]) or clean(row["ROUTE_NAME"]) or "Unnamed road",
            "aadt": int(aadt),
            "year": year,
            "quality": quality,
            "from": clean(row["START_LABEL"]),
            "to": clean(row["END_LABEL"]),
            "geometry": geometry,
        })
    result = {"year": YEAR, "source": SOURCE, "methodology": METHODOLOGY, "segments": segments}
    output = ROOT / "dist/data/traffic.json"
    with output.open("w", encoding="utf-8", newline="\n") as file:
        json.dump(result, file, ensure_ascii=False, separators=(",", ":"))
        file.write("\n")
    print(f"Wrote {len(segments)} of {total} VDOT road features to {output.name} ({output.stat().st_size:,} bytes).")


if __name__ == "__main__":
    main()
