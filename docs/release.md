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

## 2. Publish

1. Push to `main`. The [Check and publish](../.github/workflows/pages.yml) workflow repeats the checks above and publishes `dist/` to GitHub Pages only if they pass. A pull request runs the checks without publishing.
2. Run the release probe at the public URL.

```sh
python scripts/smoke.py https://alex-kamenev.github.io/site-scout/
```

GitHub Pages caches files for up to ten minutes. Raise the `?v=` number on a changed script or stylesheet when a page must not mix old and new files.

## 3. Read the result

| Check | Pass condition |
| --- | --- |
| HTTP smoke | Three pages, three app and stylesheet files, 11 datasets, and six media assets return HTTP 200 on the same origin. Each response has the expected type and content marker and fits its size limit. |
| Search data | The Trends JSON contains city-level indices. |
| Browser entry | Open the [homepage](https://alex-kamenev.github.io/site-scout/) in a fresh session and confirm it reaches the map. Check **Replay with sound** on a browser that permits playback. |
| Browser comparison | From the homepage, select Jackson Ward in **Shortlist storefronts** and choose **Compare this storefront**. The [comparison shortcut](https://alex-kamenev.github.io/site-scout/?storefront=clay#sales-mix) should also open with Jackson Ward as Space A in a fresh tab. Set Space B to Belmont. In the current coffee shop example, the **Left after base rent** row reads $3,582 and $4,827. Belmont leads by $1,245. |
| Browser return | Open Belmont's test plan, then follow **Back to sales comparison**. Confirm the two spaces and result are restored. |

[`scripts/smoke.py`](../scripts/smoke.py) prints a line for each passing URL and exits on the first failure. The browser steps exercise JavaScript and session behavior separately.

## 4. Recover a failed release

Revert the faulty commit and push. The workflow checks and publishes the previous files again. To restore a recent release faster, open its run under **Actions** and choose **Re-run all jobs**. Then run the production smoke and browser checks again.

## Another host

`dist/` works on any static host. On one that reads [`_headers`](../dist/_headers), such as Cloudflare Pages, add `--verify-headers` to the smoke command to check the response headers too. The earlier upload at `site-scout-richmond.pages.dev` is separate. A push here does not update it.
