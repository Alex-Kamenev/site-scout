# Engineering roadmap

[Back to the README](README.md) · [Current architecture](docs/architecture.md)

## Today

GitHub Pages serves a single Richmond-area bundle. Data imports and checks run offline. The browser handles scoring, comparisons, and locally saved test results. A push to `main` runs the [release checks](docs/release.md) and publishes to the [public URL](https://alex-kamenev.github.io/site-scout/).

## What I'd add, in order

| Trigger | Change | How I'd verify it |
| --- | --- | --- |
| Frequent releases | Smoke the candidate URL in CI and run the storefront flow in a browser before publishing. | The comparison reproduces the reference result. A broken route, malformed snapshot, or lost selection blocks the release. |
| Regular source refreshes | Publish immutable files by market and release. Put source date, size, schema version, and checksum in a manifest. Keep a pointer to the current passing release. | A bad snapshot stays unpublished. Rollback restores a matching set of pages and data. Alert on failed production probes and stale sources. |
| More markets or slower devices | Load only the selected market's data. Cache public results by release, market, business type, and radius. Split map data by view only if download or pan measurements justify it. | Measure cold and warm loads on a laptop and a mid-range phone. Track time to a usable map and pan and filter latency. Check modeled travel against a sample of independent routes before a new market launches. |
| Demand for shared plans | Keep maps on the CDN. Add managed sign-in, a stateless API behind a load balancer, and Postgres with bounded connection pools. Run imports in a background queue with retries keyed by source and release. | Load-test API latency, failures, and DB connection use. Test owner isolation, session expiry, revocation, duplicate count writes, and deletion. |

## If shared plans are needed

```mermaid
flowchart LR
    Sources[Scheduled imports] --> Queue[Import queue]
    Queue --> Validation[Validate a market release]
    Validation --> CDN[Versioned map and data on CDN]
    CDN --> Browser[Site Scout]
    Browser -->|Save or share a plan| LB[Load balancer]
    LB --> API[Stateless API]
    Identity[Managed identity] --> API
    API --> DB[Postgres with bounded connections]
```

Keep private records out of shared caches. Check ownership in the API and database. Log request IDs and timings without customer inputs. Add retention and deletion before collecting account data.

## Before predicting business outcomes

Collect authorized, dated outcomes and reconstruct what was known when each owner chose a location. Test against a simple local baseline on later time periods and other markets. Publish uncertainty and coverage before treating any score as a probability.
