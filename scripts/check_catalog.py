"""Verify the release's source relationships in a constrained SQLite catalog."""

import argparse
import json
import sqlite3
from pathlib import Path


DATA = Path(__file__).resolve().parents[1] / "dist" / "data"


def read(name):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def build_catalog(connection, market, trends):
    """Join one listing catalog to comparable, versioned search observations."""
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript("""
        CREATE TABLE search_snapshot (
            id INTEGER PRIMARY KEY,
            concept TEXT NOT NULL,
            term TEXT NOT NULL,
            period TEXT NOT NULL,
            source TEXT NOT NULL,
            UNIQUE(term, period, source)
        ) STRICT;
        CREATE TABLE market_city (name TEXT PRIMARY KEY) STRICT;
        CREATE TABLE city_interest (
            snapshot_id INTEGER NOT NULL REFERENCES search_snapshot(id),
            city TEXT NOT NULL REFERENCES market_city(name),
            score INTEGER CHECK(score BETWEEN 0 AND 100),
            PRIMARY KEY(snapshot_id, city)
        ) STRICT;
        CREATE TABLE listing (
            id TEXT PRIMARY KEY,
            city TEXT NOT NULL REFERENCES market_city(name),
            address TEXT NOT NULL,
            source TEXT NOT NULL
        ) STRICT;
    """)
    with connection:
        connection.executemany("INSERT INTO market_city VALUES (?)", [
            (city,) for city in sorted({city for observation in trends.values() for city in observation["indices"]})
        ])
        for concept, observation in trends.items():
            version = connection.execute(
                "INSERT INTO search_snapshot(concept, term, period, source) VALUES (?, ?, ?, ?)",
                (concept, observation["keyword"], observation["period"], observation["source"]),
            ).lastrowid
            connection.executemany("INSERT INTO city_interest VALUES (?, ?, ?)", [
                (version, city, value) for city, value in observation["indices"].items()
            ])
        connection.executemany("INSERT INTO listing VALUES (?, ?, ?, ?)", [
            (lease["id"], lease.get("demandMarket", market["defaultDemandMarket"]), lease["address"], lease["url"])
            for lease in market["leases"]
        ])
    return connection.execute("SELECT count(*) FROM listing JOIN city_interest USING (city)").fetchone()[0]


def main():
    """Run the audit in memory unless the caller selects a new database path."""
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--output", type=Path, help="Write the catalog to a new SQLite database")
    output = args.parse_args().output
    market, trends = read("market"), read("trends")
    if output:
        output.touch(exist_ok=False)
    connection = sqlite3.connect(output if output else ":memory:")
    try:
        count = build_catalog(connection, market, trends)
        audit_constraints(connection)
    finally:
        connection.close()
    if count != len(market["leases"]) * len(trends):
        raise ValueError("Every listing must have one matching city observation per business type.")
    print(f"SQLite catalog verified {count} listing-to-city search links.")


def audit_constraints(connection):
    """Check bound text and reject a listing that references an unknown city."""
    connection.execute("SAVEPOINT checking")
    try:
        name = "O'Brien's storefront"
        connection.execute("INSERT INTO listing VALUES (?, ?, ?, ?)", ("test-safe", "Richmond", name, "https://example.com"))
        actual = connection.execute("SELECT address FROM listing WHERE id = ?", ("test-safe",)).fetchone()[0]
        if actual != name:
            raise ValueError("Bound address text changed.")
        try:
            connection.execute("INSERT INTO listing VALUES (?, ?, ?, ?)", ("test-unknown", "Unknown City", name, "https://example.com"))
        except sqlite3.IntegrityError:
            pass
        else:
            raise ValueError("Catalog accepted an unknown search market.")
    finally:
        connection.execute("ROLLBACK TO checking")
        connection.execute("RELEASE checking")


if __name__ == "__main__":
    main()
