"""Build the search snapshots from pinned Google Trends city and weekly exports."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
from datetime import date, timedelta
from urllib.parse import quote

DESTINATION = Path(__file__).resolve().parents[1] / "dist" / "data" / "trends.json"
CITIES = ("Richmond", "Mechanicsville")
TERMS = {"coffee": "coffee shop", "restaurant": "restaurants", "salon": "hair salon",
         "pizza": "pizza", "sushi": "sushi", "ramen": "ramen", "bar": "cocktail bar"}
COMPARE = ("coffee", "pizza", "sushi", "ramen", "bar")
PERIOD = "2025-11-29 to 2026-11-28"
QUERY = "https://trends.google.com/trends/explore?date=2025-11-29%202026-11-28&geo=US-VA-556&q="


def extract(path, term):
    """Validate the export identity and preserve Google's normalized indices."""
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.reader(stream))
    header = ["City", f"{term}: (11/29/25 - 11/28/26)"]
    if header not in rows or ["Category: All categories"] not in rows[:2]:
        raise ValueError(f"Expected the pinned {term} city export with all categories.")
    values = {}
    for row in rows[rows.index(header) + 1:]:
        if len(row) != 2 or row[0] not in CITIES:
            continue
        city, raw = row
        if city in values or raw and (not raw.isdecimal() or not 0 <= int(raw) <= 100):
            raise ValueError(f"Invalid or repeated Trends row for {city}.")
        values[city] = int(raw) if raw else None
    if values.keys() != set(CITIES):
        raise ValueError("The export must include both Richmond and Mechanicsville.")
    return {
        "keyword": term, "region": "Richmond-Petersburg, VA",
        "period": PERIOD, "network": "Web Search", "resolution": "City",
        "source": QUERY + quote(term), "csvSha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "indices": {city: values[city] for city in CITIES},
    }


def compare(path):
    """Average weekly records from one jointly normalized metro query."""
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = [row for row in csv.reader(stream) if row]
    terms = [TERMS[key] for key in COMPARE]
    expected = ["Week", *(f"{term}: (Richmond-Petersburg VA)" for term in terms)]
    if rows[:2] != [["Category: All categories"], expected]:
        raise ValueError("Expected the five concepts in one Richmond-Petersburg weekly export.")
    weeks = rows[2:]
    start = date(2025, 11, 23)
    if len(weeks) != 53 or any(len(row) != len(expected) or date.fromisoformat(row[0]) != start + timedelta(weeks=index)
                               for index, row in enumerate(weeks)):
        raise ValueError("The shared comparison must use the pinned weekly period.")
    averages = {}
    for key, column in zip(COMPARE, zip(*(row[1:] for row in weeks))):
        values = [0.5 if value == "<1" else int(value) for value in column]
        if not all(0 <= value <= 100 for value in values):
            raise ValueError("Invalid weekly Trends index.")
        averages[key] = round(sum(values) / len(values), 2)
    return {"source": QUERY + ",".join(map(quote, terms)), "period": PERIOD,
            "csvSha256": hashlib.sha256(path.read_bytes()).hexdigest(), "weeklyAverages": averages}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for concept, term in TERMS.items():
        parser.add_argument(f"--{concept}", required=True, type=Path, help=f"City export for {term!r}")
    parser.add_argument("--comparison", required=True, type=Path, help="Weekly export for the five-term metro comparison")
    exports = vars(parser.parse_args())
    data = {concept: extract(exports[concept], term) for concept, term in TERMS.items()}
    comparison = compare(exports["comparison"])
    DESTINATION.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    DESTINATION.with_name("comparison.json").write_text(json.dumps(comparison, indent=2) + "\n", encoding="utf-8")
