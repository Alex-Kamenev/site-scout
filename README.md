# Site Scout

Site Scout helps small business owners find a storefront in Richmond, understand what it would cost to operate there, and test local demand before signing a lease.

[Open the live app](https://alex-kamenev.github.io/site-scout/)

## Why I built it

Choosing a storefront means pulling together listings, a map, and a budget. I wanted to put those decisions in one place and help owners gather some evidence before taking on a lease.

## What you can do

1. **Scout locations.** Pick a business type and rent budget, then see nearby competitors, travel reach, and zoning details.
2. **Work through the numbers.** Compare asking rents and change the order, price, and cost assumptions to see what each space would need to sell.
3. **Test demand.** Set a target, then log actual walk-ins, paid preorders, or delivery orders before deciding whether to move forward.

## Design choices

- **Overture supplies the map and the analysis.** Places drive the nearby-business counts. Roads power the map and help estimate how many people can reach each location. The app ships a dated extract so the same inputs produce the same results. [Extraction script](scripts/extract_overture.py)
- **One market, eight sourced listings.** I focused on Richmond so I could trace each property to its listing and supporting data. A dated listing needs a broker check before you act on it.
- **A static first version.** The browser runs the calculations and stores test results locally. Live listing feeds, accounts, and cross-device sharing were outside the first version.

## Run locally

From the repo root, run this with Python 3 and open [localhost:8765](http://127.0.0.1:8765/).

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory dist
```

The app lives in [`dist/`](dist/). Data imports and checks live in [`scripts/`](scripts/).

## Release checks

Every push to `main` runs the checks and publishes `dist/` to GitHub Pages. [Run the checks locally, release, and roll back](docs/release.md).

[Architecture](docs/architecture.md) · [Data sources](docs/data-sources.md) · [Roadmap](ROADMAP.md)
