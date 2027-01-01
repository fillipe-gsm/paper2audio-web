# Ad slots and the sponsor-read design

Status: the slot exists on the conversion/wait screen as a **house
placeholder** — no third-party script is loaded until a network approves
the site and an id is configured at build time. Revenue is ~$0 at current
traffic; this ticket wires the slots so they exist and records the design
for the direct-sold sponsor read.

## What ships today

- One tasteful unit, **only on the conversion/wait screen** (below the
  conversion card in `components/convert.js` via `renderAdSlot()` in
  `main.js`). No pre-roll video, no forced clicks, no interstitials.
- **House placeholder when unconfigured**: a quiet dashed box ("This space
  stays ad-free until we find a sponsor…") with zero third-party requests.
- **Config-gated loading**: `ETHICALADS_ID` / `CARBONADS_ID` build
  variables inject `ads.ethicaladsId` / `ads.carbonadsId` into
  `window.__PTA_CONFIG__` (see `build.mjs`); `components/ads.js` renders
  the matching embed only when an id exists. Both unset → placeholder.

## Publisher applications (do these early — approval takes time)

- [ ] EthicalAds: <https://www.ethicalads.io/publishers/> — developer
      audience, flat image/text units, no behavioural tracking. They ask
      for the site URL, a traffic estimate, and content notes: describe
      Paper to Audio as a free client-side PDF→audiobook converter for
      researchers.
- [ ] Carbon Ads: <https://www.carbonads.net/> — invite-driven network for
      dev tools; a single 260×130 (or responsive) vendor unit. They ask
      for the site URL, monthly impressions, and a placement description.

Applications need the production domain live, so they belong with the
cutover ticket (#8): apply right after `paper2audio.dev` serves v2, and
note that the slots are already wired — approval then only needs the two
build variables in Workers Builds.

## Wiring a network once approved

1. Set `ETHICALADS_ID` (publisher id from the EthicalAds dashboard) or
   `CARBONADS_ID` (placement/serve id from the Carbon dashboard) in the
   Workers Builds environment variables and redeploy.
2. Confirm the embed snippet against the network's current docs — the
   component's markup (`data-ea-publisher` / `data-ea-type="image"` for
   EthicalAds, the `cdn.carbonads.com/carbon.js?serve=…` script for
   Carbon) follows their standard embeds but should be re-checked at
   approval time, before it sees traffic.
3. If a Content-Security-Policy header is ever added to the deployment
   (there is none today), it must allow the network origins, e.g.
   `script-src https://media.ethicalads.io` or
   `script-src https://cdn.carbonads.com` plus the network's own origins.

## COOP/COEP compatibility

Production deliberately serves **no COOP/COEP headers** (see the Pages
ticket and the spike notes). That means no cross-origin isolation
requirements: ad iframes and scripts load normally. If the
`credentialless` COOP experiment is ever re-enabled on staging or
production, third-party ad frames must remain loadable — under
`credentialless` they do (they are cross-origin iframes that receive no
credentials), but this should be re-verified with the live embeds before
flipping the header, and `require-corp` (the incompatible mode) must stay
off.

## Sponsor-read slot (design — do not implement yet)

The podcast-style alternative: a **15–20 s TTS-generated audio intro
baked into the audiobook**, sold directly once traffic exists. It is
backend-free by construction — the sponsor copy is a chunk of text, and
the whole product is already a chunk-to-audio pipeline running in the
browser.

Mechanism, reusing what exists:

- The sponsor copy ships with the deployment (a build-time config value,
  e.g. `SPONSOR_READ` with `{ text, label, url }`), never per-request.
- At conversion start, the controller prepends one synthetic "section"
  whose `chunk_texts` are the sponsor copy — labelled `kind: "sponsor"`,
  excluded from extraction estimates. The engine, checkpoints, and
  IndexedDB stores treat it like any other chunk; no new code paths in
  synthesis.
- The M4B muxer needs **zero changes**: sections become chapters, so the
  audiobook simply gains a leading "Sponsored by X" chapter, and the
  player shows it like any other section.
- Per-section downloads skip it (sponsor intro is not part of a section
  M4B); the full audiobook keeps it. Re-converting after edits reuses its
  checkpoint like any other unchanged chunk, so the sponsor read costs
  one engine pass, not a re-synthesis.
- Rotation: with more than one sponsor, pick by date or document id —
  deterministic, no server.
- Housekeeping that comes with selling: disclosure copy ("This chapter is
  sponsored"), a visible link in the app when a sponsor is active, and a
  clear rule that sponsor copy never touches user documents.

Sellable properties: CPM-equivalent pricing is meaningless at this scale;
charge per slot per week, capped by conversion volume shown in Umami.
The read is in the listener's chosen voice, which keeps the production
consistent and the cost zero beyond a few seconds of synthesis.
