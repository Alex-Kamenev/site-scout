# Architecture

[Back to the README](../README.md)

Site Scout is a static app built with HTML, CSS, and JavaScript modules. Python imports the source data offline. GitHub Pages serves the resulting files directly from `dist/`. Ranking and sales calculations run in the browser. SQLite is used only by a release check.

```mermaid
flowchart LR
    Sources[Overture and other sources] --> Import[Offline imports and validation]
    Import --> Snapshot[Static pages and JSON snapshots]
    Snapshot --> CDN[GitHub Pages]
    CDN --> App[Explorer, Build notes, and launch brief]
    App --> Storage[Browser storage]
```

## Follow the code

| Task | Files |
| --- | --- |
| Open the explorer or draw the map | [`app.mjs`](../dist/app.mjs), [`map.mjs`](../dist/map.mjs) |
| Change the study bounds or scoring weights | [`study.json`](../dist/study.json), [`config.mjs`](../dist/config.mjs) |
| Load and validate snapshots | [`data.mjs`](../dist/data.mjs) |
| Measure nearby places or rank storefronts | [`model.mjs`](../dist/model.mjs), [`rank.mjs`](../dist/rank.mjs) |
| Edit the sales or lease math | [`sales-model.mjs`](../dist/sales-model.mjs), [`lease-editor.mjs`](../dist/lease-editor.mjs) |
| Track visits and orders or continue into a brief | [`demand.mjs`](../dist/demand.mjs), [`session.mjs`](../dist/session.mjs), [`brief.mjs`](../dist/brief.mjs) |

## Ranking and sales

- **Rank** priced spaces within budget by 65% map fit and 35% rent headroom. Where every eligible space has a comparable search index across cities, search contributes 45% of that adjusted score. When travel is enabled and available for all eligible spaces, it contributes 20% of the final score. The explorer and Build notes call the same ranking function.
- **Estimate reach** on the Overture street network using Census block populations and scheduled GRTC service. The walk, drive, and bus signals have 45%, 35%, and 20% weights. Population estimates can overlap by mode. See the [access extractor](../scripts/extract_access.py) and [snapshot](../dist/data/access.json).
- **Compare sales** by subtracting order costs and channel fees, then deducting the selected monthly rent once. Money calculations use integer cents. Cash due at signing is separate. The demand log compares the latest two measured days against a target and keeps actual counts separate from example sales.

The ranking helps choose which spaces to visit. Zoning, traffic, and neighborhood context sit alongside the score. [See the ranking example](https://alex-kamenev.github.io/site-scout/process.html#rank-proof)

## Data failure and storage

- The explorer requests 11 data files. Build notes requests the four ranking inputs. The launch brief requests listings and zoning, and adds mapped places for a catalog business type.
- The loader checks response type and size, times out requests after eight seconds, and validates each snapshot. Invalid listings fall back to the bundled dated catalog. Missing places or street geometry leave the remaining features usable. [Outage checks](../scripts/test-data-outages.mjs)
- Test results stay in local browser storage. Comparison and lease inputs stay in the tab session. The optional browser model picks a preset ad. The app validates its choice and keeps notes on the page.
- Source links are restricted to approved HTTPS hosts. Each page carries a content security policy that allows same-origin assets and blocks form submissions. GitHub Pages does not send custom response headers, so [`_headers`](../dist/_headers), which also blocks framing, applies only on a host that reads it.

## Publish and roll back

A [GitHub Actions workflow](../.github/workflows/pages.yml) runs the release checks and publishes `dist/` without a build step. [Release commands, smoke assertions, and rollback](release.md)

## What changes at scale

Use the [roadmap](../ROADMAP.md) for release versioning, larger markets, monitoring, and a proposed shared-plan architecture.
