# Release and smoke test

[Back to the README](../README.md) · [Architecture](architecture.md)

## 1. Check the release locally

Run from the repo root with Node 24 and Python 3.12, the versions used for verification.

```sh
node scripts/check-release.mjs
node scripts/check-business-catalog.mjs
node scripts/check-demand.mjs
node scripts/test-data-outages.mjs
python scripts/check_catalog.py
python scripts/check_navigation.py
```

These cover ranking and sales math, the business catalog, saved test results, data outages, data joins, and internal links. Add `--benchmark` to `check-release.mjs` to compare map scoring with the original implementation.

Serve `dist/` in one terminal and run the smoke check in another.

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory dist
```

```sh
python scripts/smoke.py http://127.0.0.1:8765/
```

## 2. Upload the production build

1. Record the Git commit and the data release ID in [`study.json`](../dist/study.json). Upload `dist/` as a folder, or zip its contents with `index.html`, `_headers`, `assets/`, and `data/` at the archive root.
2. In the existing `site-scout-richmond` Cloudflare Pages project, choose **Create deployment**, **Production**, then **Save and deploy** after the upload completes. Record the new deployment and the previous passing one.
3. Run the release probe at the canonical URL.

```sh
python scripts/smoke.py https://site-scout-richmond.pages.dev/ --verify-headers
```

[Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)

## 3. Read the result

| Check | Pass condition |
| --- | --- |
| HTTP smoke | Three pages, three app and stylesheet files, 11 datasets, and six media assets return HTTP 200 on the same origin. Each response has the expected type and content marker and fits its size limit. |
| Search data | The Trends JSON contains city-level indices. |
| Production headers | `--verify-headers` checks every response against [`dist/_headers`](../dist/_headers), including the content security policy. |
| Browser entry | Open the [homepage](https://site-scout-richmond.pages.dev/) in a fresh session and confirm it reaches the map. Check **Replay with sound** on a browser that permits playback. |
| Browser comparison | From the homepage, select Jackson Ward in **Shortlist storefronts** and choose **Compare this storefront**. The [comparison shortcut](https://site-scout-richmond.pages.dev/?storefront=clay#sales-mix) should also open with Jackson Ward as Space A in a fresh tab. Set Space B to Belmont. In the current coffee shop example, the **Left after base rent** row reads $3,582 and $4,827. Belmont leads by $1,245. |
| Browser return | Open Belmont's test plan, then follow **Back to sales comparison**. Confirm the two spaces and result are restored. |

[`scripts/smoke.py`](../scripts/smoke.py) prints a line for each passing URL and exits on the first failure. The browser steps exercise JavaScript and session behavior separately.

## 4. Recover a failed release

In **Deployments**, open the previous passing production release's **More actions** menu and choose **Rollback to this deployment**. Run the production smoke and browser checks again at the canonical URL. [Cloudflare rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/)
