const SAMPLES = {
  short:
    "The micro-paper argues that small, citable research ideas deserve better tooling.",
  long: `Deep learning models are remarkably good at compressing patterns from large
datasets into reusable representations. Yet most scientific papers still report
experiments on datasets so small that a careful baseline could match them. In
this work we ask how far a tiny dataset can be stretched before the model
notices, and we find that the answer depends more on the evaluation protocol
than on the architecture. We release our protocol, our baselines, and a
checklist for reviewers who receive small-data papers.`,
};

const results = [];
const logEl = document.getElementById("log");
const playerEl = document.getElementById("player");
const resultsBody = document.querySelector("#results tbody");
const copyButton = document.getElementById("copy");

function log(message) {
  logEl.textContent += (logEl.textContent ? "\n" : "") + message;
}

function engineChoice() {
  return document.querySelector('input[name="engine"]:checked').value;
}

function sampleChoice() {
  return document.querySelector('input[name="sample"]:checked').value;
}

function kb(bytes) {
  return bytes == null ? "n/a" : `${(bytes / 1024).toFixed(0)} KB`;
}

function heapPeak() {
  // Chromium-only heuristic heap readout; other engines/browsers report n/a.
  return performance.memory ? performance.memory.usedJSHeapSize : null;
}

function showResult(result) {
  results.push(result);
  copyButton.disabled = false;
  const row = resultsBody.insertRow();
  for (const value of [
    result.engine,
    result.sample,
    result.loadSeconds == null ? "n/a" : `${result.loadSeconds.toFixed(1)} s`,
    result.synthSeconds == null ? "n/a" : `${result.synthSeconds.toFixed(2)} s`,
    result.audioSeconds == null ? "n/a" : `${result.audioSeconds.toFixed(2)} s`,
    result.rtf == null ? "n/a" : result.rtf.toFixed(3),
    kb(result.firstLoadBytes),
    kb(result.heapPeakDeltaBytes),
    result.error ?? "ok",
  ]) {
    row.insertCell().textContent = value;
  }
}

/**
 * Play produced audio and return its duration in seconds.
 */
function play(float32, sampleRate, label) {
  playerEl.replaceChildren();
  const buffer = new AudioContext().createBuffer(
    1,
    float32.length,
    sampleRate,
  );
  buffer.copyToChannel(float32, 0);
  const wav = encodeWav(buffer);
  const audio = new Audio(URL.createObjectURL(new Blob([wav], { type: "audio/wav" })));
  audio.controls = true;
  const caption = document.createElement("p");
  caption.className = "muted";
  caption.textContent = label;
  playerEl.append(caption, audio);
  return buffer.duration;
}

function encodeWav(buffer) {
  const channel = buffer.getChannelData(0);
  const bytes = new ArrayBuffer(44 + channel.length * 2);
  const view = new DataView(bytes);
  const write = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + channel.length * 2, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, channel.length * 2, true);
  for (let i = 0; i < channel.length; i += 1) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, channel[i])) * 0x7fff, true);
  }
  return bytes;
}

function resourceBytes(names) {
  let total = null;
  for (const entry of performance.getEntriesByType("resource")) {
    if (names.some((needle) => entry.name.includes(needle))) {
      if (total === null) total = 0;
      total += entry.transferSize > 0 ? entry.transferSize : entry.encodedBodySize;
    }
  }
  return total;
}

async function runKokoro(sampleText) {
  const start = performance.now();
  const heapBefore = heapPeak();
  const { KokoroTTS } = await import(
    "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm"
  );
  const tts = await KokoroTTS.from_pretrained(
    "onnx-community/Kokoro-82M-v1.0-ONNX",
    { dtype: "q8", device: "wasm" },
  );
  const loadSeconds = (performance.now() - start) / 1000;
  const firstLoadBytes = resourceBytes([
    "Kokoro-82M",
    "kokoro-js",
    "@huggingface",
    "transformers",
  ]);

  const synthStart = performance.now();
  const output = await tts.generate(sampleText, { voice: "af_heart" });
  const synthSeconds = (performance.now() - synthStart) / 1000;
  const audioSeconds = play(
    output.audio,
    output.sampling_rate,
    "kokoro-js · af_heart",
  );

  return {
    engine: "kokoro-js (q8)",
    sample: sampleChoice(),
    loadSeconds,
    synthSeconds,
    audioSeconds,
    rtf: synthSeconds / audioSeconds,
    firstLoadBytes,
    heapPeakDeltaBytes:
      heapPeak() !== null && heapBefore !== null ? heapPeak() - heapBefore : null,
  };
}

async function runKitten(sampleText, variant) {
  const start = performance.now();
  const heapBefore = heapPeak();
  // Vendored copy of red40maxxer/kitten-tts-2-web (Apache-2.0, NOTICE kept):
  // cross-origin Worker construction is forbidden, so the dist must be
  // same-origin. Refresh with the repo's dist/ when evaluating new versions.
  const { KittenTTS } = await import("../assets/kitten/index.js");
  const progress = [];
  const tts = await KittenTTS.load({
    model: variant,
    weights: "int4",
    // Models are self-hosted from this origin: Hugging Face's edge behaves
    // inconsistently for cross-origin browser fetches from the branch-preview
    // *.workers.dev domains (curl sees CORS headers, Chromium gets none),
    // which broke first-load there. Self-hosting is also the plan for #6.
    hub: new URL("../assets/kitten/models/", import.meta.url).href,
    // The vendored dist (now shared with the app) sits one level deeper
    // than upstream's dist/, so the default `../assets/` resolution needs an
    // explicit path.
    assets: new URL("../assets/kitten/assets/", import.meta.url).href,
    onProgress: (p) => {
      progress.push(p);
      log(`  load progress: ${JSON.stringify(p)}`);
    },
  });
  const loadSeconds = (performance.now() - start) / 1000;
  const firstLoadBytes = resourceBytes([
    "kitten-tts-2-nano",
    "kitten-tts-2-pico",
    "kitten-tts-2-web",
    "KittenML",
  ]);

  const voice = tts.voices?.[0]?.key ?? undefined;
  const synthStart = performance.now();
  const { audio, sampleRate } = await tts.generate(sampleText, {
    voice,
    speed: 1,
  });
  const synthSeconds = (performance.now() - synthStart) / 1000;
  const audioSeconds = play(audio, sampleRate, `kitten ${variant} · ${voice}`);

  return {
    engine: `kitten-tts-2-web (${variant} int4)`,
    sample: sampleChoice(),
    loadSeconds,
    synthSeconds,
    audioSeconds,
    rtf: synthSeconds / audioSeconds,
    firstLoadBytes,
    heapPeakDeltaBytes:
      heapPeak() !== null && heapBefore !== null ? heapPeak() - heapBefore : null,
  };
}

document.getElementById("run").addEventListener("click", async () => {
  const engine = engineChoice();
  const sampleText = SAMPLES[sampleChoice()];
  const button = document.getElementById("run");
  button.disabled = true;
  logEl.textContent = `engine=${engine}, sample=${sampleChoice()}`;
  playerEl.replaceChildren();
  try {
    const result =
      engine === "kokoro"
        ? await runKokoro(sampleText)
        : await runKitten(sampleText, engine === "kitten-pico" ? "pico" : "nano");
    log(`done: RTF ${result.rtf?.toFixed(3) ?? "n/a"}`);
    showResult(result);
  } catch (error) {
    log(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
    showResult({
      engine,
      sample: sampleChoice(),
      loadSeconds: null,
      synthSeconds: null,
      audioSeconds: null,
      rtf: null,
      firstLoadBytes: null,
      heapPeakDeltaBytes: null,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    button.disabled = false;
  }
});

copyButton.addEventListener("click", () => {
  void navigator.clipboard.writeText(JSON.stringify(results, null, 2));
  copyButton.textContent = "Copied!";
  setTimeout(() => {
    copyButton.textContent = "Copy results JSON";
  }, 1500);
});
