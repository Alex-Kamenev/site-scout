"""Refresh Richmond's private establishment counts from the BLS QCEW annual files."""

import csv
import io
import json
from pathlib import Path
from urllib.request import urlopen


FILE = Path(__file__).resolve().parents[1] / "dist" / "data" / "history.json"
CODES = {"coffee": ("722515",), "restaurant": ("7225",), "salon": ("812111", "812112"), "bar": ("722410",)}
AREA = "51760"


def year_counts(year):
    url = f"https://data.bls.gov/cew/data/api/{year}/a/area/{AREA}.csv"
    with urlopen(url, timeout=25) as response:
        rows = csv.DictReader(io.TextIOWrapper(response, encoding="utf-8-sig"))
        counts = {row["industry_code"]: int(row["annual_avg_estabs"]) for row in rows if row["own_code"] == "5"}
    return {category: sum(counts[code] for code in codes) for category, codes in CODES.items()}


def main():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    values = [year_counts(year) for year in data["years"]]
    for category in CODES:
        data["local"][category]["counts"] = [series[category] for series in values]
    FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
