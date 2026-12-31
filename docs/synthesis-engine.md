# Synthesis engine decision (ticket web #5)

**Decision: adopt `kitten-tts-2-web` (KittenTTS 2) as the default engine —
`nano` int4 as the default everywhere, `pico` int4 as the low-end/
battery-friendly option — with `kokoro-js` kept as the non-English
fallback engine.** Device benchmarks (below) confirm the rule's
conditions: stable runtime, sub-realtime RTF on desktop, mid-range
Android, and iOS, and listening tests put nano close behind Kokoro.
#6 may expose nano/pico as a quality/speed preference; nano is the
sensible default (the Android nano RTF ~0.78 thermal headroom is the
argument for keeping pico one toggle away).

## What was evaluated

| | kokoro-js (baseline) | kitten-tts-2-web (KittenTTS 2) | old `kitten-tts-nano-0.1` |
|---|---|---|---|
| Architecture | StyleTTS2-style, single-shot phonemes→waveform | LLM-style: text → autoregressive S3 codec tokens → codec decoder | Kokoro-style single-shot (same as kokoro) |
| Model download (en) | ~92 MB (q8) | **nano 8.8 MB / pico 4.0 MB** (int4); int8 17.4 / 8.0 MB | 23.8 MB |
| Voices payload | ~2 MB | 5.2 MB all / **0.5 MB per voice** (nano); 2.1 / 0.5 MB (pico) | 10 KB |
| G2P | bundled phonemizer (misaki/espeak lineage) | **full JS port of the official front end** (misaki lexicon + CMUdict + BART for OOV + spaCy tokenizer/tagger; matches the Python package bit-for-bit on 748/748 test sentences) | espeak-ng only |
| Languages (in-browser) | en solid; other languages depend on the bundled phonemizer (verify in #6) | **English only** (today) | en only |
| Runtime maturity | mature, widely used | young community port, active (updated days before this spike), 0 stars, single maintainer | unmaintained lineage (superseded by KittenTTS 2) |
| COOP/COEP needed | no (single-shot, WASM SIMD) | **no** (built-in 149 KB Rust WASM runtime, single-threaded; `onnxruntime-web` optional fallback) | n/a |

Key research findings:

- **KittenTTS 2 is not a phoneme→waveform model.** The upstream docstring is
  explicit: unlike the old ONNX models, it reads *text*, generates S3 codec
  tokens autoregressively, and decodes them with a codec. A hand-rolled
  in-browser runtime would mean a JS tokenizer, an autoregressive loop with
  the Python package's sampling/penalty logic, a second codec-decoder graph,
  and a port of `kitten-text-processing` — far beyond a spike.
- **The community port `red40maxxer/kitten-tts-2-web` solves exactly that**
  (Apache-2.0, `NOTICE` kept in our vendored copy): worker-based inference,
  Cache-API persistence of models/voices/G2P, sentence streaming, optional
  per-voice packs, and the built-in Rust WASM runtime that makes
  `onnxruntime-web` (and its 14.8 MB WASM + COEP pressure) optional.

## Benchmarks

Automated desktop runs (Chromium, WASM, single-threaded), same machine for
both engines. **Caveat: this machine is heavily CPU-throttled — treat the
kokoro numbers as pessimistic and the comparison as relative, not absolute.**

| Engine | First load | Synthesis of ~28–32 s audio | RTF |
|---|---|---|---|
| kokoro-js q8 | ~92 MB, load measured in minutes | 55–160 s | **1.9 – 5.0** |
| kitten pico int4 | ~8.5 MB | 3.9 s | **0.138** |
| kitten nano int4 | ~13 MB | 9.2 s | **0.290** |
| kitten pico/nano (self-hosted, verified on the preview deployment) | same | 4.6 s / 8.7 s | **0.165 / 0.274** |

Port author's published numbers (Chrome, real desktop, pico int4): WASM
memory ~12 MB after load / ~43 MB during sentence synthesis; total renderer
commit ~157–162 MB (vs 280–450 MB for `onnxruntime-web`); engine load
~0.5–0.8 s vs ~7.6 s. iOS is untested upstream.

### Device benchmarks (measured, 2024-12-31 — user runs on `/spike/`)

Load times are engine+model load; RTF = synthesis time / audio seconds.
First-load byte accounting is n/a in the JSON export (resource-timing
quirks); the port author's published first-use sizes remain the
reference (pico ~8.5 MB, nano ~13 MB with one voice pack).

| Device | Engine | Load | RTF (short) | RTF (long) | Quality (listening) |
|---|---|---|---|---|---|
| Desktop, Firefox | pico int4 | 0.8 s | 0.13 | — | slightly "muffled" on good speakers |
| Desktop, Firefox | nano int4 | 1.2 s | 0.26 | — | barely worse than Kokoro; user's go-to |
| Motorola edge 40 neo (mid-range), Android 15, Firefox | pico int4 | 0.7–0.8 s | 0.38 | 0.36 | no audible pico/nano difference on phone speakers |
| Motorola edge 40 neo (mid-range), Android 15, Firefox | nano int4 | 0.9–1.0 s | 0.76 | 0.78 | |
| iPhone 11, iOS 26.6, Safari | pico int4 | 0.9–1.4 s | 0.19 | 0.18 | |
| iPhone 11, iOS 26.6, Safari | nano int4 | 1.1–1.5 s | 0.38 | 0.47 | |

Reading of the numbers:

- **Sub-realtime everywhere**, including a mid-range Android phone.
- The tightest spot is **nano on the mid-range Android: RTF ~0.78** —
  faster than realtime but with little headroom; synthesizing a full
  paper means a sustained CPU load for tens of minutes (battery/thermal
  consideration for #6's background scheduling). pico halves that.
- **iOS works**: the iPhone 11 (A13, 2019 hardware) ran both engines
  comfortably in Safari — the upstream "iOS untested" caveat is now
  covered for this device class.
- kokoro-js device numbers are still pending (preview-URL limitation,
  see the field note); not blocking — kokoro is the non-English fallback
  and its quality is already known to top the others, at a much larger
  cost in size and speed.

## The multilingual trade-off (and the hybrid that resolves it)

KittenTTS 2 upstream is multilingual (mini: 16 languages; nano/pico: 8
languages, one model each), but the in-browser port covers **English only** —
the non-English G2P (espeak-ng via `espeakng_loader`) is not ported. That
would give up v1's multilingual reach, which is not acceptable by itself.

Proposed hybrid for #6/#7:

- **English papers** (the overwhelming majority of arXiv-style input):
  kitten-tts-2-web, nano int4 — 13× model download, >10× synthesis speed in
  the like-for-like run, lower memory.
- **Non-English papers**: kokoro-js fallback — bigger download, but English
  users never pay for it, and non-English users get working synthesis instead
  of none. The worker picks the engine after the extraction response reveals
  the language, and downloads only that engine's payload.

This keeps both engines' payloads out of each other's critical path. If the
port later ships an espeak-ng.wasm G2P for other languages, the kokoro
fallback can be retired.

## Risks

- **Bus factor 1, unofficial port.** Mitigations: Apache-2.0 license, we
  vendor the dist (`site/spike/kitten/`, refresh from upstream when
  evaluating), the API surface we use is small (`load`, `stream`,
  `phonemize`, `dispose`), and the synthesis worker can swap engines behind
  one interface. Worst case: fork or fall back to kokoro-js.
- **Upstream randomness**: the models add noise to the voice source, so runs
  are not bit-identical — harmless for audiobooks, noted so nobody chases a
  non-bug.
- **Quality**: 17M/7M params vs Kokoro's 82M — listening tests: nano
  barely worse than Kokoro; pico slightly muffled on good speakers,
  indistinguishable on phone speakers. nano is the default.
- **iOS**: tested first-hand on an iPhone 11 (Safari, iOS 26.6) — both
  engines run well; other iPhone classes remain unverified.

## How to reproduce

- Deployed site: `/spike/` (pick engine + sample, listen, copy JSON).
- Locally: `npm run dev` → `http://127.0.0.1:4173/spike/`.
- The kitten dist is vendored at `site/spike/kitten/`; refresh from
  `red40maxxer/kitten-tts-2-web` `dist/` when a new version lands (the spike
  needs an explicit `assets:` path because of the vendored nesting).

### Field note: Hugging Face CORS vs the branch-preview domains

First-load from the *branch-preview* `*.workers.dev` domain failed with
`NetworkError` on every HF fetch while the same page worked from localhost
and from the production origin. Diagnosis trail: curl with the very same
`Origin` header receives correct `access-control-allow-origin` echoes from
HF on every hop — but Chromium gets **no response at all** from that page
context (curl cannot reproduce it, so it's fingerprint/origin-dependent
edge behavior on HF's side, cause not pinned down). Fix: the kitten
payloads are **self-hosted** under `/spike/models/` and loaded through the
engine's `hub` option — which is the pattern the synthesis worker will use
anyway, so the spike now de-risks that too. `kokoro-js` still fetches from
HF (its ~92 MB file exceeds the per-file Workers asset limit); it works
from localhost and the production origin — on a branch-preview URL, expect
kokoro to fail while kitten works. Observed failure modes differ by
client: Chromium gets no response at all, Firefox got HF **404s without
CORS headers** — i.e. HF's edge is unreliable for this cross-site pattern
in general, not just for one browser. If #6 ever needs to serve
kokoro-class payloads from our own infrastructure, the escape hatch is a
**Cloudflare R2 bucket** (custom domain, configurable CORS, no per-file
limit) rather than Workers static assets.
