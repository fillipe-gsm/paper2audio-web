Vendored copy of `@audio/encode-aac-fdk` v1.0.0
(https://www.npmjs.com/package/@audio/encode-aac-fdk), MIT (see LICENSE),
used as the AAC encoding fallback where WebCodecs has no AAC encoder
(Firefox, unbranded Chromium/Linux). `aac-encode.js` probes WebCodecs
first and transparently uses the Fraunhofer FDK AAC v2.0.3 encoder
compiled to WebAssembly otherwise; the wasm is inlined as base64 in
`src/fdk.wasm.js` (no loader, no separate file), and the FDK module is
only fetched when the WebCodecs path is unavailable.

The FDK encoder is distributed under its own license (LICENSE.fdk-aac),
which permits redistribution with that notice. AAC-LC patents have
expired, so no patent pool license is required for our use.

Upstream offers no version pin beyond the package version; refresh from
`npm pack @audio/encode-aac-fdk` when updating.
