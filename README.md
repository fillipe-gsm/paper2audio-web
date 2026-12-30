# Paper2Audio (web)

Static site + client-side UI for [paper2audio.dev](https://paper2audio.dev/):
turn a scientific PDF into a chaptered audiobook. The v2 architecture pairs
this frontend with one stateless extraction API (`paper2audio-extraction`);
voice synthesis and M4B assembly run in the browser.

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
npm run test:e2e   # Playwright, all browsers (mocked API, no backend needed)
npm run api:types  # regenerate the API schema types from a running API
```

Tests never call a real backend: `tests/support/mock-api.js` installs a
deterministic fake of the API on Playwright pages, and unit tests stub
`fetch`.

## Configuration

`site/assets/js/app/config.js` defaults to a same-origin API. A deployment
may inject `__PTA_CONFIG__` (via `config.js` replacement) to point at a
different API origin — required when the UI is served from Cloudflare Pages
and the extraction API lives on its own host.

The Umami website id placeholder `__UMAMI_WEBSITE_ID__` is replaced at
deploy time; when it is missing, analytics stay fully disabled.

## License

AGPL-3.0-or-later. Copyright (c) Fillipe Goulart.
