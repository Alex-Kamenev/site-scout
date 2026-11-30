# Site Scout engineering roadmap

This roadmap covers work proposed after the current [reviewer demo](README.md). See [architecture and deployment](docs/architecture.md) for the working system and how to publish it.

## 1. Automate the reviewer journey

Run the existing [release checks](README.md#release-checks) on pull requests. Serve the bundled `dist/` fixtures in CI and repeat the smoke check against the candidate deployment. Add a browser case for the full storefront flow.

**Pass when** the intro fades into the app, Escape dismisses it, and reduced motion bypasses it. With the default coffee shop, half-mile radius, and $3,500 budget, Stonewall leads before search and Belmont leads after it. Choose both storefronts, enter a lease quote and charges, and confirm that rent comes out once. Save two paid-preorder counts and check the recommendation. Removing street geometry, places, or the lease file should preserve the parts of the flow that still have data.

## 2. Publish a versioned snapshot and rehearse rollback

Add a release manifest with the source commit, schema and release IDs, and each dataset's path, source, date, size, and SHA-256. Publish it with an immutable bundle. Set a freshness window per source and identify who reviews the next update. Keep the previous passing release available for rollback.

**Pass when** the explorer, brief, and Build notes all load the same release. A missing or mismatched required file blocks publication. A stale source is identified by name and date. Restoring the previous bundle reproduces its comparison results.

## 3. Measure the pilot before expanding

Measure time to a usable map, download size, and pan, filter, and comparison latency on a laptop and a mid-range phone. Use the existing heat-grid benchmark to compare calculations and isolate slow computation. Measure a cold and warm cache before setting a transfer or responsiveness budget.

If a second market exceeds the loader or performance limits, publish a self-contained bundle per market. Keep shared calculation keys tied to an explicit release, market, business type, and radius.

**Pass when** loading one market fetches only its own data and meets the pilot budget. The Richmond release still reproduces its pinned ranks. Before another market uses travel-based ranking, compare a predefined sample of modeled trips with independent routes and report coverage and error.

## 4. Add accounts when people need shared plans

Start when pilot users regularly need to recover or share scenarios across devices. Follow the proposed [accounts design](docs/architecture.md#accounts-and-shared-plans). Save the owner, market, release ID, and assumptions with each scenario. Use an idempotent write keyed by scenario and date for aggregate counts.

**Pass when** two test users cannot read or edit each other's records through either the API or database policy. Test session expiry, revocation, a repeated count write, and deletion of a scenario with its observations. Size the service and connection pool against load-test evidence.

## 5. Validate predictions before publishing them

Begin when there are authorized outcomes tied to a defined group of storefronts. Pick an outcome such as 12-month survival and use inputs available when each owner made the decision. Compare with a simple local industry baseline on held-out periods and markets.

**Pass when** the model meets predeclared accuracy, calibration, and coverage targets. Report sample size and uncertainty by business category and market. Keep the screening index where data is too sparse.
