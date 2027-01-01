# Paper2Audio (web)

Static site + client-side UI for [paper2audio.dev](https://paper2audio.dev/):
turn a scientific PDF into a chaptered audiobook. The v2 architecture pairs
this frontend with one stateless extraction API (`paper2audio-extraction`);
voice synthesis (shipped, ticket #6) and M4B assembly (#7) run entirely in
the browser.

The app is a three-step flow: upload → review → listen. Synthesis uses
[`kitten-tts-2-web`](https://huggingface.co/red40maxxer/kitten-tts-2-web)
(KittenTTS 2 nano int4 by default, pico as the fast/low-end option) with the
model payloads self-hosted from the site itself; the engine runs inside a
module Web Worker, per-chunk PCM checkpoints land in IndexedDB, and a
paused/refreshed/crashed run resumes from its checkpoint. Downloads:
**chaptered M4B** (AAC-LC 64 kbps, one chapter per section, QuickTime
chapter track + Nero chpl + iTunes metadata, assembled by a minimal
pure-JS muxer in `site/assets/js/app/synthesis/m4b/`), per-section M4B
files, and a WAV fallback. Encoding runs through WebCodecs where the
browser has an AAC encoder (Safari, branded Chrome on Windows/macOS) and
falls back to the vendored Fraunhofer FDK encoder compiled to wasm
(`site/assets/vendor/aac/`, fetched only when WebCodecs can't serve the
config) — so **M4B export works in every modern browser**, Firefox and
Linux Chromium included. The engine decision and device benchmarks are
recorded in `docs/synthesis-engine.md`.

## Provenance

The initial tree derives almost entirely from the v1 frontend
(`fillipe-gsm/paper-to-audio-frontend` at `a865744`), copied by the sole
author of both repositories. v1 carried MIT; this repository is licensed
**AGPL-3.0-or-later** (see `LICENSE`). v1's auth and credit flows were
stripped during the bootstrap — v2 has no accounts and nothing to pay for.

## Development

```sh
npm ci
npm run dev        # static server on http://127.0.0.1:8080
npm run check      # typecheck + unit tests (vitest)
npm run test:e2e   # Playwright, all browsers (mocked API; the convert tests
                   # run the real synthesis engine headlessly)
npm run api:types  # regenerate the API schema types from a running API
```

Tests never call a real backend: `tests/support/mock-api.js` installs a
deterministic fake of the API on Playwright pages, and unit tests stub
`fetch`.

## Configuration

`site/assets/js/app/config.js` defaults to a same-origin API. Deployments
inject `window.__PTA_CONFIG__` (via `build.mjs`, from the `PTA_API_BASE`
environment variable) to point at a different API origin — required when
the UI is served from Cloudflare Pages and the extraction API lives on its
own host.

The Umami website id placeholder `__UMAMI_WEBSITE_ID__` is replaced by
`build.mjs` from the `UMAMI_WEBSITE_ID` environment variable; when it is
missing, analytics stay fully disabled.

## Deploying to Cloudflare (Workers Builds, static assets)

The site is plain static HTML — no bundler, no framework. It deploys as a
**Workers static-assets-only project** (the dashboard's unified "Create an
app" flow no longer offers Pages for new projects; this is the documented
pivot from ticket #2). `wrangler.jsonc` points at `site-dist/` and maps
unknown paths to the 404 page.

Workers Builds (git-connected) runs:

- **Build command:** `npm ci && node build.mjs` (produces `site-dist/`, a
  pristine copy of `site/` plus any deploy-time injections; the source tree
  is never modified)
- **Deploy command:** `npx wrangler deploy` (uses the pinned devDependency)
- **Preview command:** `npx wrangler versions upload` (PR preview builds,
  keep "Enable Preview builds" on)
- **Path (advanced):** repo root — not `site-dist` (that field is the
  working directory, not the output directory)
- **Production branch:** `main`

The project name must match the `name` in `wrangler.jsonc`
(`paper2audio` → `paper2audio.<account>.workers.dev`). Local deploys use
`npm run deploy`.

Environment variables (set per environment in the dashboard):

| Variable | Purpose | When |
|---|---|---|
| `UMAMI_WEBSITE_ID` | Umami website id; unset keeps analytics off | once the VM-hosted Umami site is registered |
| `PTA_API_BASE` | extraction API origin (e.g. `https://api.paper2audio.dev`) | from ticket #3 on |

Until the custom domain moves (cutover, #8), develop against the free
`*.workers.dev` URL.

**Routing note:** the app has no client-side routes — every page is a
directory with its own `index.html`, served natively by the assets
`auto-trailing-slash` handling. There is no `_redirects` file; unknown
paths serve `site/404.html` with a 404 status
(`not_found_handling: "404-page"`).

## SharedArrayBuffer / COOP-COEP header strategy

Recorded before the synthesis worker ticket (#6), as agreed in staging
(paper2audio-extraction `staging/Caddyfile`):

- **Production serves no COOP/COEP headers.** `Cross-Origin-Embedder-Policy`
  would break third-party ad iframes (the ads ticket #9), and nothing in the
  v2 plan needs `SharedArrayBuffer`:
  - M4B assembly is pure JavaScript (no `ffmpeg.wasm`) — #7;
  - the synthesis worker uses single-threaded WASM (SIMD) — kokoro-js and
    the KittenTTS spike (#5/#6) run without SAB.
- If a multithreading experiment ever needs SAB, opt in *locally only* by
  uncommenting the header block in the extraction repo's
  `staging/Caddyfile`. `Cross-Origin-Embedder-Policy: credentialless` is the
  documented fallback (keeps third-party iframes loadable in Chromium) — and
  a decision to ship it would have to be revisited against #9 first.

## License

AGPL-3.0-or-later. Copyright (c) Fillipe Goulart.
