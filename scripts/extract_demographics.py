"""Build storefront Census tract profiles from the 2020–2024 ACS and TIGERweb."""

from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DATA = Path(__file__).resolve().parents[1] / "dist" / "data"
YEAR = 2024
TRACT_LAYER = f"https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_ACS{YEAR}/MapServer/8"
TABLE_BASE = (
    f"https://www2.census.gov/programs-surveys/acs/summary_file/{YEAR}/table-based-SF/data/5YRData/"
)
TABLES = ("B01001", "B19001", "B19013")
TRACT_PREFIX = "1400000US"
COUNTIES = {"51760": "Richmond city", "51085": "Hanover County"}
SQUARE_METERS_PER_SQUARE_MILE = 2589988.110336
WINDOW = 128 * 1024
STRIDE = WINDOW - 4096  # Keep adjacent windows wide enough to overlap a cut row.

AGE_BRACKETS = (
    ("Under 18", (*range(3, 7), *range(27, 31))),
    ("18 to 64", (*range(7, 20), *range(31, 44))),
    ("65 and over", (*range(20, 26), *range(44, 50))),
)
INCOME_BRACKETS = (
    ("Under $50,000", range(2, 11)),
    ("$50,000 to $99,999", range(11, 14)),
    ("$100,000 and over", range(14, 18)),
)


def locate_tract(item):
    """Match the official parcel-linked address point against 2024 tract boundaries."""
    label, parcel = item
    lon, lat = parcel["addressPoint"]
    params = {
        "geometryType": "esriGeometryPoint",
        "geometry": f"{lon},{lat}",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "GEOID,COUNTY,BASENAME,AREALAND",
        "returnGeometry": "false",
        "f": "json",
    }
    with urlopen(f"{TRACT_LAYER}/query?{urlencode(params)}", timeout=20) as response:
        payload = json.load(response)
    features = payload.get("features", [])
    if len(features) != 1:
        raise ValueError(f"{label} did not match exactly one 2024 Census tract")
    tract = features[0]["attributes"]
    geoid = tract["GEOID"]
    if len(geoid) != 11 or geoid[:5] not in COUNTIES or tract["AREALAND"] <= 0:
        raise ValueError(f"Invalid tract geography for {label}: {tract}")
    return label, tract


def table_url(table):
    return f"{TABLE_BASE}acsdt5y{YEAR}-{table.lower()}.dat"


def read_range(url, start, end):
    request = Request(url, headers={"Range": f"bytes={start}-{end}"})
    with urlopen(request, timeout=30) as response:
        byte_range = response.headers.get("Content-Range", "").removeprefix("bytes ")
        if response.status != 206 or "/" not in byte_range:
            raise ValueError(f"Expected a Census byte-range response for {url}")
        actual_range, size = byte_range.split("/")
        first, last = (int(value) for value in actual_range.split("-"))
        size = int(size)
        if first != start or last != min(end, size - 1) or last >= size:
            raise ValueError(f"Unexpected Census byte range: {byte_range}")
        raw = response.read(WINDOW + 1)
    if len(raw) != last - first + 1:
        raise ValueError(f"Incomplete Census byte range for {url}")
    return raw, size


def read_table(table, ids):
    """Find the requested GEO_IDs in a sorted Census summary file without a full download."""
    url = table_url(table)
    header, total = read_range(url, 0, WINDOW - 1)
    columns = header.splitlines()[0].decode("ascii").split("|")
    if columns[0] != "GEO_ID":
        raise ValueError(f"Unexpected header in {table}")
    windows = {}
    found = {}
    targets = {TRACT_PREFIX + key for key in ids}
    last = max(0, math.ceil((total - WINDOW) / STRIDE))

    def window(index):
        if index in windows:
            return windows[index]
        start = index * STRIDE
        end = min(total - 1, start + WINDOW - 1)
        data, size = (header, total) if index == 0 else read_range(url, start, end)
        if size != total:
            raise ValueError(f"Census updated {table} during extraction")
        lines = data.split(b"\n")[1:]
        if end < total - 1:
            lines.pop()
        lines = [line.rstrip(b"\r") for line in lines if line]
        keys = [line.split(b"|", 1)[0].decode("ascii") for line in lines]
        if not keys or keys != sorted(keys):
            raise ValueError(f"Census GEO_ID order changed for {table}")
        for key, line in zip(keys, lines):
            if key in targets:
                found[key] = dict(zip(columns, line.decode("ascii").split("|"), strict=True))
        windows[index] = (keys[0], keys[-1])
        return windows[index]

    for target in sorted(targets):
        low, high = 0, last
        while target not in found and low <= high:
            index = (low + high) // 2
            first, final = window(index)
            if target < first:
                high = index - 1
            elif target > final:
                low = index + 1
            else:
                break
        if target not in found:
            raise ValueError(f"{target} is missing from {table}")
    return {key.removeprefix(TRACT_PREFIX): row for key, row in found.items()}


def value(row, table, kind, index):
    result = int(row[f"{table}_{kind}{index:03}"])
    if result < 0:
        raise ValueError(f"Unavailable ACS estimate or margin for {row['GEO_ID']}: {table}_{kind}{index:03}")
    return result


def summary(row, table, brackets):
    total = value(row, table, "E", 1)
    if total <= 0:
        raise ValueError(f"No denominator for {row['GEO_ID']} in {table}")
    result = []
    for label, members in brackets:
        count = sum(value(row, table, "E", member) for member in members)
        moe = round(math.sqrt(sum(value(row, table, "M", member) ** 2 for member in members)))
        result.append({"label": label, "count": count, "percent": round(count * 100 / total, 1), "moe": moe})
    if sum(entry["count"] for entry in result) != total:
        raise ValueError(f"Bracket estimates do not reconcile for {row['GEO_ID']} in {table}")
    return result


def under_five(row):
    """Combine the B01001 male and female under-five counts and approximate 90% margin."""
    members = (3, 27)
    count = sum(value(row, "B01001", "E", member) for member in members)
    margin = math.hypot(*(value(row, "B01001", "M", member) for member in members))
    return {"count": count, "moe": round(margin)}


def main():
    parcels = json.loads((DATA / "zoning.json").read_text(encoding="utf-8"))["listings"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        tracts = dict(pool.map(locate_tract, parcels.items()))
        geoids = {tract["GEOID"] for tract in tracts.values()}
        ages, incomes, medians = pool.map(lambda table: read_table(table, geoids), TABLES)
    profiles = {}
    for listing_id, tract in tracts.items():
        key = tract["GEOID"]
        land = tract["AREALAND"] / SQUARE_METERS_PER_SQUARE_MILE
        pop = value(ages[key], "B01001", "E", 1)
        profiles[listing_id] = {
            "geoid": key,
            "tract": tract["BASENAME"],
            "county": COUNTIES[key[:5]],
            "population": pop,
            "populationMoe": value(ages[key], "B01001", "M", 1),
            "landSqMi": round(land, 5),
            "density": round(pop / land),
            "ages": summary(ages[key], "B01001", AGE_BRACKETS),
            "underFive": under_five(ages[key]),
            "incomes": summary(incomes[key], "B19001", INCOME_BRACKETS),
            "households": value(incomes[key], "B19001", "E", 1),
            "medianIncome": value(medians[key], "B19013", "E", 1),
            "medianIncomeMoe": value(medians[key], "B19013", "M", 1),
            "source": f"https://data.census.gov/table/ACSDT5Y{YEAR}.B01001?g={TRACT_PREFIX}{key}",
        }
    dataset = {
        "vintage": f"{YEAR - 4}–{YEAR}",
        "geography": "Census tract",
        "sources": {
            "population": table_url("B01001"),
            "income": table_url("B19001"),
            "medianIncome": table_url("B19013"),
            "land": TRACT_LAYER,
        },
        "listings": profiles,
    }
    (DATA / "demographics.json").write_text(
        json.dumps(dataset, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Matched {len(profiles)} listings to {len(geoids)} Census tracts")


if __name__ == "__main__":
    main()
