# Site Scout

I built Site Scout for the Valid take-home. It helps a small business owner shortlist Richmond-area storefronts and decide where to test an idea. Overture Maps supplies the businesses and roads used to measure competition and travel reach.

[Open the live demo](https://site-scout-richmond.pages.dev/)

## Review the demo

1. Keep the coffee shop example and the half-mile radius. Open the gold lease pin at **300 W Clay St** or select **Jackson Ward corner storefront** under **Shortlist storefronts**.
2. Choose **Compare this storefront** and select **Belmont on Broad, Suite J** as Space B. Overture shows 18 mapped competitors near the Jackson Ward space and zero near Belmont in this snapshot. Edit the sales and lease assumptions to see how the comparison changes.
3. Choose **Plan a test** for one site. Set a daily target and use **Record a storefront test** to compare it with observed counts.
4. Open **Build notes** to see how local search interest and travel reach change the ranking.

The opening fades into the map. It plays narration when the browser allows it. Choose **Replay with sound** below the main heading to hear it on demand. Press Escape or tap the intro to close it early. Reduced motion and direct section links skip the automatic opening.

## Run locally

From the source folder, serve the bundled app and data with Python 3.

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open [127.0.0.1:8765](http://127.0.0.1:8765/). The browser loads the static files from `dist/`.

## Where things live

| Path | What it covers |
| --- | --- |
| [`dist/`](dist/) | The deployable app, public data snapshots, and assets. |
| [`scripts/`](scripts/) | Data import and rebuild tools, release checks, and a smoke test. |
| [Architecture and deployment](docs/architecture.md) | How the app works, how to publish and roll back, and what would change at scale. |
| [Engineering roadmap](ROADMAP.md) | The proposed work in order, with a test for each milestone. |
| [Pilot data sources](docs/data-sources.md) | Candidate inputs and questions to answer before using them. |

## Data shipped with the demo

| Input | Source and scope |
| --- | --- |
| [Map scope](dist/study.json) | The November 18, 2026 Overture release supplies 4,318 places eligible for map fit, 203 records marked permanently closed, and 15,571 road segments. Competitor counts use a straight-line radius. Zoom out for a wider basemap. The drawn boundary marks the area covered by site scoring. |
| [Search interest](dist/data/trends.json) and [food comparison](dist/data/comparison.json) | The seven detailed concepts use Google Trends exports. A city index is shared across addresses. Rankings omit unavailable values. [Coffee shop query](https://trends.google.com/trends/explore?date=2025-11-29%202026-11-28&geo=US-VA-556&q=coffee%20shop) · [Food comparison query](https://trends.google.com/trends/explore?date=2025-11-29%202026-11-28&geo=US-VA-556&q=coffee%20shop,pizza,sushi,ramen,cocktail%20bar) |
| [Travel reach](dist/data/access.json) | Estimates based on 2020 Census block populations, the Overture street network, and scheduled GRTC routes. The resident estimates for each mode can overlap. |
| [Leases](dist/data/market.json) and [zoning](dist/data/zoning.json) | Eight dated listings and their official parcel and district matches. Use the listing links to confirm availability, recurring costs, and permitted uses. |
| [Traffic](dist/data/traffic.json) | VDOT's 2025 average daily vehicle counts. Select a road count in the map to see the original source record and quality code. |
| [Neighborhoods](dist/data/demographics.json) and [taxes](dist/data/taxes.json) | 2020–2024 Census tract estimates and published Richmond, Hanover, and Virginia tax rates. |
| [Business history](dist/data/history.json) | Richmond establishment counts from BLS QCEW, U.S. survival benchmarks from BLS BED, and a dated sample of reported local openings and closures. |

The location score is a screening index. Search interest and mapped businesses can guide a shortlist. Validate the actual space, costs, and demand before committing to a lease.

## Release checks

Run these from the source folder. The handoff was verified with Node 24 and Python 3.12.

```sh
node scripts/check-release.mjs
node scripts/check-business-catalog.mjs
node scripts/check-demand.mjs
node scripts/test-data-outages.mjs
python scripts/check_catalog.py
python scripts/check_navigation.py
```

With the local server running, use `python scripts/smoke.py http://127.0.0.1:8765/` to check served routes, app files, and data. Run `node scripts/check-release.mjs --benchmark` to compare heat-grid results and timings.

## Refresh data and assets

Use the pinned inputs in `dist/study.json` and source URLs in `dist/data/`. Each importer writes a checked-in snapshot.

```sh
python -m pip install -r requirements.txt
python scripts/extract_overture.py
```

- Run `python scripts/extract_overture.py --context-only` to refresh just the surrounding roads and water. Lease points use the [U.S. Census Geocoder](https://geocoding.geo.census.gov/geocoder/locations/address).
- Run the [access, history, zoning, traffic, and demographics extractors](scripts/). Pin a valid GRTC service date and confirm the latest ordinance and parcel records. Rebuild Census tract profiles after parcel changes. Review the rates, links, and checked date in `dist/data/taxes.json`.
- Download the city and weekly Google Trends CSVs from the linked queries. Run `python scripts/import_trends.py --help` for the required inputs. The importer checks the terms and dates and fingerprints each CSV.
- Confirm the location, date, and source of each local opening or closure before changing `localEvents` in `dist/data/history.json`. Run `node scripts/build-snapshot-catalog.mjs` after editing listings or the study definition.

The collie was generated in [Tripo Studio](https://studio.tripo3d.ai/) and animated in Blender. To regenerate its WebP, supply the original embedded GLB, Blender's Python module, NumPy, and Pillow. The [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) narration starts after a short pause for the city flyover.

```sh
python scripts/render-tripo-h35-guide.py collie.glb dist/assets/scout-guide.webp --tail --full-mesh
```

## Attribution

See [Overture Maps attribution and licenses](https://docs.overturemaps.org/attribution/) for the notices for each source in the Places data. The Richmond road and water extract is available at [`dist/data/basemap.json`](dist/data/basemap.json) under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors and Overture Maps Foundation.
