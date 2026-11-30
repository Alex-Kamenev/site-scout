"""Probe the three user routes and the pinned datasets on a running release."""

import argparse
import json
from pathlib import Path
from time import perf_counter
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen


def probe(base, verify_headers=False):
    """Check status, served identity and timing for same-origin release URLs."""
    targets = {
        "": ("text/html", b'id="demand-log"', 32_768),
        "brief.html": ("text/html", b'id="launch-main"', 32_768),
        "process.html": ("text/html", b"How Site Scout was built", 32_768),
        "app.mjs": ("text/javascript", b"loadSnapshot", 100_000),
        "data.mjs": ("text/javascript", b"loadSnapshot", 50_000),
        "styles.css": ("text/css", b".storefront-hero", 80_000),
        "data/places.json": ("application/json", b'"records"', 2_500_000),
        "data/basemap.json": ("application/json", b'"roads"', 3_000_000),
        "data/market.json": ("application/json", b'"leases"', 32_768),
        "data/history.json": ("application/json", b'"localEvents"', 32_768),
        "data/trends.json": ("application/json", b"csvSha256", 8192),
        "data/comparison.json": ("application/json", b"weeklyAverages", 4096),
        "data/access.json": ("application/json", b"walkResidents", 8192),
        "data/zoning.json": ("application/json", b"parcelId", 32_768),
        "data/traffic.json": ("application/json", b'"aadt"', 1_500_000),
        "data/demographics.json": ("application/json", b'"density"', 32_768),
        "data/taxes.json": ("application/json", b'"retailSales"', 8192),
        "assets/city-block.webp": ("image/webp", b"WEBP", 100_000),
        "assets/scout-guide.webp": ("image/webp", b"WEBP", 160_000),
        "assets/scout-guide.mp3": ("audio/mpeg", b"ID3", 200_000),
        "assets/scout-icon.png": ("image/png", b"\x89PNG\r\n\x1a\n", 64_000),
        "assets/site-scout-share.jpg": ("image/jpeg", b"\xff\xd8\xff", 100_000),
        "assets/survey-pin.webp": ("image/webp", b"WEBP", 32_768),
    }
    origin = urlsplit(base).netloc
    expected_headers = {}
    if verify_headers:
        lines = (Path(__file__).resolve().parents[1] / "dist" / "_headers").read_text(encoding="utf-8").splitlines()
        expected_headers = dict(line.strip().split(": ", 1) for line in lines if line.startswith("  "))
    for path, (mime, marker, limit) in targets.items():
        start = perf_counter()
        request = Request(urljoin(base, path), headers={"User-Agent": "SiteScoutReleaseCheck/1.0"})
        with urlopen(request, timeout=8) as response:
            final = urlsplit(response.url)
            body = response.read(limit + 1)
            served_mime = response.headers.get_content_type()
            matches = served_mime == mime and marker in body
            if mime == "text/javascript":
                matches = served_mime in {"text/javascript", "application/javascript"} and marker in body
            if mime == "audio/mpeg":
                # GitHub Pages labels MP3 files audio/mp3.
                matches = served_mime in {"audio/mpeg", "audio/mp3"} and body.startswith(marker)
            if mime == "image/webp":
                # Windows Python's preview server can lack a WebP MIME mapping.
                local_binary = final.hostname in {"localhost", "127.0.0.1"} and served_mime == "application/octet-stream"
                matches = (served_mime == mime or local_binary) and body[:4] == b"RIFF" and body[8:12] == marker
            if (final.netloc != origin or final.scheme != urlsplit(base).scheme or response.status != 200
                    or len(body) > limit or not matches):
                raise ValueError(
                    f"Unexpected response for {path or '/'}: HTTP {response.status}, {served_mime}, "
                    f"{len(body)} bytes. Expected {mime} with a matching release marker."
                )
            for name, value in expected_headers.items():
                if response.headers.get(name) != value:
                    raise ValueError(f"Missing or different {name} response header for {path or '/'}.")
        if path == "data/trends.json":
            document = json.loads(body)
            if not document or not all(item.get("indices") and item.get("resolution") == "City" for item in document.values()):
                raise ValueError("A city search snapshot is missing.")
        print(f"OK {path or '/'}  {round((perf_counter() - start) * 1000)} ms")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", help="Running app URL, for example http://127.0.0.1:8765/")
    parser.add_argument("--verify-headers", action="store_true", help="Check the host applies the policies in dist/_headers")
    args = parser.parse_args()
    probe(args.base.rstrip("/") + "/", verify_headers=args.verify_headers)
