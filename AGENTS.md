# AGENTS.md

## Project Overview

This is a multi-client **Meta (Facebook/Instagram) Ads reporting dashboard**
built for Growth Syndicate. Each client gets their own static dashboard page
that shows ad spend, funnel metrics, and creative performance, pulled live
from a shared Cloudflare Worker backend that proxies the Meta Graph API.

The UI language is **Thai** — keep all user-facing strings in Thai.

## Repository Structure

```
wanthara-spa/index.html # Client dashboard: Wanthara Spa (CLIENT_ID = "wanthara")
orx-coconut/index.html  # Client dashboard: ORX Tropical Selection (CLIENT_ID = "orx_coconut")
tamrap-wan/index.html   # Client dashboard: ตำรับว่าน (CLIENT_ID = "tamrap_wan")
worker.js                # Cloudflare Worker backend — Meta Graph API proxy (deployed as "report-backend")
index.html               # Root landing/client-list page
package.json              # Only declares @babel/core + @babel/preset-react; no build step is actually run
_extracted.jsx            # Scratch/reference extract of dashboard JS — not wired into any build
campaigns_check.json      # Scratch data dump used for ad-hoc analysis — not loaded by the app
Archive.zip               # Snapshot/backup of deployed files — not part of the source of truth
```

There is no build tool, bundler, package manager workflow, test suite, or
linter in this project. Don't introduce one unless explicitly asked.

## Frontend Conventions

- Each client dashboard is a **single self-contained `index.html`** file.
  There is no build step: React, ReactDOM, and Babel Standalone are loaded
  from CDN (`unpkg.com`), and the app's JSX is compiled **in the browser**
  via `<script type="text/babel">`.
- `wanthara-spa/index.html`, `orx-coconut/index.html`, and `tamrap-wan/index.html`
  share nearly identical CSS and JS scaffolding (color theme, layout,
  chart/table components). Each file only differs in a small config block
  near the top of the script (`WORKER`, `CLIENT_ID`, `CLIENT_NAME`, `AOV`,
  etc.) and client-specific copy.
- **There is no shared template/import mechanism.** If you change shared
  logic, styling, or a bug fix that isn't client-specific, apply the same
  change to *every* client `index.html` file, not just the one you're
  looking at.
- The **folder name is independent of `CLIENT_ID`** — the folder is just
  the deployed URL path (e.g. `/wanthara-spa`, `/tamrap-wan`) and can be
  renamed freely without touching `worker.js` or any other client's file.
  `worker.js` only ever looks at the `?client=` query param and the
  `Origin` header (domain only, never the path), so it has no dependency
  on folder/path names.
- Keep dashboards as flat, dependency-free HTML files. Don't add a bundler,
  npm build step, or convert these into a framework app unless the user
  asks for it.
- `_extracted.jsx` and `campaigns_check.json` are scratch/reference files,
  not part of the live app — don't assume they're in sync with the real
  dashboards, and don't edit them expecting it to affect the site.

## Backend (`worker.js`) Conventions

`worker.js` is a Cloudflare Worker that proxies the Meta Graph API for all
clients from one deployment. Routing between clients is done via env vars,
keyed by `CLIENT_ID`:

- `META_TOKEN` (secret) — shared ads_read access token
- `PAGE_TOKENS` (secret) — JSON map of `{ client_id: page_access_token }`
- `ACCOUNTS` (text) — JSON map of `{ client_id: ad_account_id }`
- `PAGE_IDS` (text, optional) — JSON map of `{ client_id: page_id }`
- `ALLOWED_ORIGIN` (text) — comma-separated list of allowed CORS origins
- `password` (secret) — gates the `/home` onboarding-docs endpoint

Endpoints: `/clients`, `/home?password=x`, `/insights?client=x&days=90`,
`/ads?client=x&days=90`, `/all?client=x&days=90`, `/img?client=x&ad=<adId>`.

When adding a new endpoint or client-facing behavior, keep the same
`client_id`-keyed pattern so it stays consistent across `ACCOUNTS`,
`PAGE_TOKENS`, and `PAGE_IDS`.

## Deployment

- Frontend → **Cloudflare Pages** (`gw-report.pages.dev`)
- Backend → **Cloudflare Worker** named `report-backend`
  (`report-backend.growthsyndicate789.workers.dev`)
- This directory is not currently a git repository and there is no CI —
  changes are deployed by uploading files directly to Cloudflare.

## Adding a New Client (checklist)

1. In the **Growth Syndicate Global** Facebook Business Portfolio, grant
   access to the client's Ad Account, Facebook Page, and Instagram account.
2. Under **System users**, select the `Web-Report` system user → **Assign
   assets** → add the ad account, page, and IG account with full permission.
3. Get a **Page Access Token** for the client's page via Graph API Explorer
   (`<page_id>?fields=name,access_token`).
4. Collect three values: **ad account id**, **page id**, **page access
   token**.
5. In the Cloudflare dashboard → Workers & Pages → `report-backend` →
   Settings → Variables and secrets, add the new client under the same
   `client_id` key in all three of `ACCOUNTS`, `PAGE_IDS`, and
   `PAGE_TOKENS`. The key **must match exactly** across all three or the
   client's data won't resolve.
   ⚠️ `ACCOUNTS` and `PAGE_IDS` are raw JSON text — a single syntax
   mistake (e.g. a missing `"` around a value) makes the whole map fail
   to parse, which silently breaks **every** client, not just the new
   one (`worker.js` falls back to `{}` on parse failure). After editing,
   verify with `GET /clients` — it should list all client ids, not `[]`.
6. Create a new folder (e.g. `new-client/index.html`) by copying an
   existing client dashboard (`wanthara-spa/index.html` is a good
   template) and updating the config block (`WORKER`, `CLIENT_ID`,
   `CLIENT_NAME`, `AOV`). The folder name can be anything — it doesn't
   need to match `CLIENT_ID`.

## Secrets & Security

- Real access tokens, page tokens, and the `/home` password must live only
  in Cloudflare Worker environment variables/secrets — **never hardcode
  live credentials in source files**, including docs or comments.
- `worker.js` and the root `index.html` currently have restrictive file
  permissions — treat them as sensitive and avoid pasting their contents
  into external tools, chats, or public locations.
- If this project is ever put under git / pushed to a remote, audit
  `worker.js` for hardcoded secrets first.
