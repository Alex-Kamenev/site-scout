# Site Scout

I built Site Scout for Valid's take-home. It helps a small business owner compare Richmond storefronts before signing a lease. Overture Maps supplies the nearby businesses and streets used for competition and travel estimates.

[Open the live demo](https://site-scout-richmond.pages.dev/)

## Try it in two minutes

1. [Open the comparison with Jackson Ward selected](https://site-scout-richmond.pages.dev/?storefront=clay#sales-mix).
2. Set **Space B** to **Belmont on Broad, Suite J**. Compare nearby coffee shops, estimated rent, and what the example sales leave for other bills.
3. Change an order or lease estimate, then choose **Plan a test** for the space you want to investigate.

## Run locally

From the repo root, run this with Python 3 and open [localhost:8765](http://127.0.0.1:8765/).

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory dist
```

## Find your way around

| Start here | What you'll find |
| --- | --- |
| [`dist/`](dist/) | Browser source, data, and assets. Cloudflare serves this folder directly. |
| [`scripts/`](scripts/) | Data imports and release checks. |
| [Architecture](docs/architecture.md) | Entry points, data flow, and ranking rules. |
| [Data sources](docs/data-sources.md) | What ships, where it comes from, and how to refresh it. |
| [Roadmap](ROADMAP.md) | What I'd add as usage and new markets justify it. |

## Release checks

[Run the local checks, deploy, and smoke-test production](docs/release.md).
