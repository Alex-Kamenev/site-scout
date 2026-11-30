# Architecture and deployment

## What runs today

Site Scout is a static web app. The host serves HTML, JavaScript, CSS, artwork, and dated JSON snapshots from `dist/`. The browser draws the map, ranks storefronts, compares costs, and stores test results. SQLite audits the listing and search-data joins during release checks.

```mermaid
flowchart LR
    Sources[Overture and supporting sources] --> ETL[Offline extracts and imports]
    ETL --> Checks[Release checks and SQLite audit]
    Checks --> Files[Static release in dist]
    Files --> App[Browser map and storefront explorer]
    Files --> Notes[Build notes]
    App --> Compare[Sales and lease comparison]
    App --> Brief[Launch brief]
    App --> Log[Local test log and CSV export]
```

| Component | Responsibility |
| --- | --- |
| `dist/app.mjs`, `map.mjs`, `intro.mjs` | Load the explorer, draw the map, and fade the opening into the page. |
| `dist/data.mjs`, `config.mjs`, `study.json` | Load and validate snapshots. Define bounds, units, category tags, and source rules. |
| `dist/model.mjs`, `rank.mjs` | Measure straight-line distance, nearby activity, rent, and ranking. Build notes use the same ranking code. |
| `dist/sales.mjs`, `sales-model.mjs`, `lease-editor.mjs` | Compare sales scenarios and recurring lease costs using integer money calculations. |
| `dist/demand.mjs`, `session.mjs`, `brief.mjs` | Save daily test counts on the device. Keep scenario and lease inputs in the tab. Open the brief with the storefront ID in its link and the selected concept from the tab. |

### Data and failure handling

Offline extractors clip Overture roads and water and select Places tags for the study area. Runtime validation checks bounds, units, IDs, and allowed source hosts. Each page requests the data it uses. The Launch brief usually reads listings and zoning and adds Places for a mapped business type. Build notes reads the four ranking inputs. Per-file limits and timeouts contain failures. A missing listing file falls back to the generated dated catalog. The map reuses road and water paths, filters nearby candidates once per heat-grid row, and recalculates the heat grid when the category or radius changes.

Zoning records join official parcels and districts to storefront IDs. VDOT traffic features keep their original record ID, count year, and quality code. Both appear as supporting information alongside the lease rank.

### Rankings and travel reach

Lease ranking begins with 65% map fit and 35% rent headroom. Where the city search index is available, the search-adjusted score blends 55% of that result with 45% search interest. With travel turned on, access contributes 20% of the final score. With the default coffee shop, half-mile radius, and $3,500 base-rent budget, Stonewall leads on map fit and rent. Adding search moves Belmont to first, and adding travel moves Jackson Ward from third to second. [Check the three ranks in Build notes](../dist/process.html).

The travel extractor builds directed walk and drive graphs from Overture segments and connectors. A bounded reverse Dijkstra search estimates journeys into each storefront. It sums the 2020 Census population of blocks whose snapped points fall within 15 minutes on foot or 10 minutes by car. The bus signal counts distinct GRTC routes scheduled to pick up within six modeled walking minutes. The access index combines log-scaled, capped walking, driving, and bus signals weighted at 45%, 35%, and 20%. Their anchors are 12,000 residents, 160,000 residents, and ten routes. Parking, congestion, and live transit would require separate inputs.

### Cost estimates and demand tests

The sales comparison starts with editable example orders and listed base rent. Per-order costs and fees come out of each channel. The example 25% delivery fee comes from the [U.S. DoorDash Plus plan](https://merchants.doordash.com/en-us/pricing). The selected monthly lease cost comes out once, and cash due at signing stays separate. Break-even rounds fixed costs divided by the contribution per sale up to a whole transaction. Use a complete all-in lease estimate or the quoted or listed base rent for that calculation.

Set a daily target for walk-ins, paid preorders, or delivery orders. The log compares the latest two measured days for that activity. Two hits suggest asking for a broker quote. Two misses suggest moving on if the test had good reach. Mixed or incomplete results call for another test. Each storefront and date has one set of totals. Blank means unmeasured and 0 means measured zero. Recorded totals are separate from sales assumptions.

### Trust boundaries

The browser renders source and draft text as text nodes, restricts source links to approved HTTPS hosts, and applies a same-origin content security policy. Release checks reject unexpected files and common unsafe DOM writes. The SQLite audit uses bound parameters and fixed identifiers. The launch brief can run with fixed ad copy or ask an available on-device browser model to select one of two preset ads. Notes stay on the brief page. A strict response validator accepts only a known ad ID.

## Publish and roll back

| Item | Requirement |
| --- | --- |
| Files | Publish the contents of `dist/` over HTTPS. Keep `data/` and `assets/` beside `index.html`. |
| Routes | `index.html` opens the explorer, `brief.html` opens the launch brief, and `process.html` shows Build notes. Paths are relative to the app root. |
| Content types | Serve `.mjs` as JavaScript, `.json` as JSON, and artwork and audio with the appropriate media types. |
| Security headers | Apply the policies from `dist/_headers` on hosts that support them. The HTML also declares its content security policy. |

1. Run the [release checks](../README.md#release-checks) from the source folder. Try the map, comparison, and launch brief with the local server.
2. Commit the release in the dedicated Site Scout repository. Upload the contents of `dist/` to the `site-scout-richmond` Cloudflare Pages project. Put `index.html` at the archive root and include `_headers` for the production response headers. [Source repository](https://github.com/Alex-Kamenev/site-scout) · [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
3. Run `python scripts/smoke.py https://site-scout-richmond.pages.dev/ --verify-headers`. Then open the public URL in a fresh browser session and check the intro, the storefront comparison, and the route back from the launch brief. Record the source commit, deployment, and data release.
4. If those checks fail, roll back to the last passing production deployment in Cloudflare Pages and repeat them. [Cloudflare Pages rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Proposed design for growth

### Data releases and monitoring

Publish immutable bundles keyed by release and geography, with a short-lived or revalidated pointer. Keep the page and datasets pinned to the same release. Public analytics can be cached by release, geography, concept, and radius. Keep private records out of shared caches.

Turn the existing smoke test into a scheduled public check once somebody can respond to alerts. Track stale datasets and failure to reproduce the pinned comparison, along with route failures. Set performance thresholds after measuring a pilot. Record the owner and recovery path for each alert.

### Accounts and shared plans

Add a stateless API, managed identity, and Postgres when pilot users need to recover or share saved plans. Keep map assets on the static host. Use bounded database pools and size the service against observed traffic. Queue large imports and make each import safe to retry by source and release. Move distance queries to PostGIS when market coverage or query load calls for it.

```mermaid
flowchart LR
    Sources[Scheduled source refresh] --> Queue[Import queue]
    Queue --> Build[Validate and build a release]
    Build --> CDN[Versioned static files on CDN]
    CDN --> Browser[Browser map and comparison]
    Browser -->|Save a plan| API[Stateless API]
    Identity[Managed identity] --> API
    API --> DB[Postgres with a bounded pool]
```

Check ownership in both API authorization and database policy. Use short-lived authenticated sessions, secure cookies, secret rotation, and rate limits. Log outcomes and request IDs without storing private inputs in logs. If the app takes uploads, quarantine and scan them before parsing them in an isolated job. Define retention and deletion before collecting account or activity data. See the [roadmap](../ROADMAP.md) for rollout triggers and acceptance checks.

## Before a commercial launch

- Check the working name, domain, and creative rights. Record the rights and distribution terms for each model, render, and voice asset. [Existing property-fit product](https://sitescouttech.com/app) · [USPTO clearance guide](https://www.uspto.gov/trademarks/search/comprehensive-clearance-search-similar-trademarks) · [Tripo asset terms](https://www.tripo3d.ai/terms)
- Keep source versions, terms, and attribution alongside each public extract. Confirm redistribution rights for any new commercial feed. [Overture attribution](https://docs.overturemaps.org/attribution/)
- Confirm the publisher and support contact. Review terms, privacy, and financial referral obligations for the proposed service before accepting payments or making lender introductions. [SBA business planning guidance](https://www.sba.gov/counseling/plan-your-business/)
