# Site Scout data

The demo reads dated JSON snapshots from [dist/data](../dist/data/). Each snapshot includes its source or release. The [study settings](../dist/study.json) pin the Overture release, analysis area, wider map bounds, and business categories.

## What ships

| Data | Coverage | How to read it |
| --- | --- | --- |
| Overture [places](../dist/data/places.json) and [basemap](../dist/data/basemap.json) | Release 2026-11-18.0. The study extract includes 4,318 places eligible for map fit, 203 marked permanently closed, and 15,571 road segments. | Competitors are counted by straight-line distance. The wider map shows roads and water beyond the scoring boundary. |
| Google Trends [by city](../dist/data/trends.json) and [by business type](../dist/data/comparison.json) | City exports cover seven concepts. A separate Richmond metro export compares five search terms. | These are relative indices. Storefronts in the same city use the same reading, and each chart uses its own query scale. |
| [Lease listings](../dist/data/market.json) and [zoning](../dist/data/zoning.json) | Eight Richmond-area listings with checked dates and parcel records. | Check availability and full costs with the broker. Confirm your exact use with the zoning office. |
| [Travel reach](../dist/data/access.json) and [road traffic](../dist/data/traffic.json) | Overture roads, 2020 Census blocks, and scheduled GRTC service for reach. VDOT 2025 vehicle counts for traffic. | Reach is modeled and can overlap across modes. VDOT counts vehicles on road segments. |
| [Neighborhoods](../dist/data/demographics.json) and [taxes](../dist/data/taxes.json) | 2020–2024 ACS tract estimates and dated Richmond, Hanover, and Virginia rates. | Tract estimates describe the area around the address. Rates depend on jurisdiction and business activity. |
| [Business history](../dist/data/history.json) | Richmond BLS QCEW establishment counts, a sample of local opening and closure reports, and national BLS survival figures. | Local reports give dated examples. The national figures cover broader industries. |

See [methods in the demo](https://alex-kamenev.github.io/site-scout/#methods) for how these inputs affect the comparison. Order volumes, prices, and most costs start as editable examples.

## Refresh a snapshot

Run only the importers for inputs you are updating. Run commands from the repo root.

1. Set the Overture release and bounds in [study.json](../dist/study.json). Install DuckDB with `python -m pip install -r requirements.txt`, then run `python scripts/extract_overture.py` to rebuild places, roads, and water. Add `--context-only` to refresh only the surrounding roads and water for the same release.
2. Verify the dated listing details in [market.json](../dist/data/market.json). Run `python scripts/extract_zoning.py` before `python scripts/extract_demographics.py`. Confirm the GRTC service date in [extract_access.py](../scripts/extract_access.py) before running it. Rebuild the packaged listing fallback with `node scripts/build-snapshot-catalog.mjs` after changing listings or study settings.
3. For search, export CSVs from the queries recorded in [trends.json](../dist/data/trends.json) and [comparison.json](../dist/data/comparison.json). Run `python scripts/import_trends.py --help` for the required arguments. The importer checks query terms and dates and records CSV hashes.
4. Use [extract_traffic.py](../scripts/extract_traffic.py) and [extract_local_history.py](../scripts/extract_local_history.py) for road counts and BLS establishment counts. Review the source and date for each change to [local reports](../dist/data/history.json) or [tax rates](../dist/data/taxes.json).
5. Run the [release checks](../README.md#release-checks) before publishing.

## Attribution

Overture Maps Foundation and OpenStreetMap contributors provide the road and water extract under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). See the [Overture source notices](https://docs.overturemaps.org/attribution/) for attribution and licenses, including the Places sources.

The intro uses a collie generated in [Tripo Studio](https://studio.tripo3d.ai/) and animated in Blender, with [Kokoro-82M narration](https://huggingface.co/hexgrad/Kokoro-82M). With the original GLB, Blender's Python module, NumPy, and Pillow, rebuild the animation with `python scripts/render-tripo-h35-guide.py collie.glb dist/assets/scout-guide.webp --tail --full-mesh`.

## Future inputs

Prioritize licensed listing updates and direct cost quotes. Consider authorized campaign results once owners run tests, and use [Economic Census](https://www.census.gov/data/developers/data-sets/economic-census.2022.html) or [QCEW](https://www.bls.gov/cew/overview.htm) benchmarks to sanity-check assumptions. Before adding a source to scoring, check its geographic coverage, update cadence, units, and reuse terms.
