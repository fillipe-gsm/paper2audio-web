/**
 * Minimal WebCodecs AudioEncoder/AudioData stand-in for e2e tests.
 *
 * Playwright's unbranded Chromium/Firefox builds ship no AudioEncoder at
 * all (AAC encoding is proprietary and only present in Safari and branded
 * Chrome on Windows/macOS), so this fake lets the M4B export path run in
 * CI. It emits deterministic pseudo-AAC frames; the muxer and download
 * wiring are what's under test, not the codec.
 */
// Installed unconditionally in the e2e that uses it: CI browsers may carry
// a real AudioEncoder without proprietary AAC support (isConfigSupported
// false), so presence alone is not a useful signal.
(() => {
  class FakeAudioData {
    constructor(init) {
      this.format = init.format;
      this.sampleRate = init.sampleRate;
      this.numberOfFrames = init.numberOfFrames;
      this.numberOfChannels = init.numberOfChannels;
      this.timestamp = init.timestamp;
      this.data = init.data;
      this._closed = false;
    }

    close() {
      this._closed = true;
    }
  }

  class FakeEncodedChunk {
    constructor(data, durationUs) {
      this._data = data;
      this.duration = durationUs;
      this.byteLength = data.length;
    }

    copyTo(target) {
      new Uint8Array(target.buffer ?? target).set(this._data, 0);
    }
  }

  class FakeAudioEncoder {
    static async isConfigSupported(config) {
      return { supported: true, config };
    }

    constructor({ output, error }) {
      this._output = output;
      this._error = error;
      this._frameIndex = 0;
      this._sampleRate = 24000;
    }

    configure(config) {
      this._sampleRate = config.sampleRate ?? 24000;
      // First output carries the decoder config (AudioSpecificConfig):
      // AAC-LC, 24 kHz, mono.
      const asc = new Uint8Array([0x13, 0x08]);
      this._output(new FakeEncodedChunk(new Uint8Array(32).fill(7), 1024e6 / this._sampleRate), {
        decoderConfig: {
          codec: config.codec,
          sampleRate: this._sampleRate,
          numberOfChannels: 1,
          description: asc,
        },
      });
    }

    encode(audioData) {
      let remaining = audioData.numberOfFrames;
      const frameSamples = 1024;
      while (remaining > 0) {
        const durationSamples = Math.min(frameSamples, remaining);
        remaining -= durationSamples;
        const payload = new Uint8Array(32);
        for (let i = 0; i < payload.length; i += 1) {
          payload[i] = (this._frameIndex * 7 + i * 13) % 251;
        }
        this._frameIndex += 1;
        this._output(
          new FakeEncodedChunk(
            payload,
            (durationSamples * 1e6) / this._sampleRate,
          ),
          undefined,
        );
      }
    }

    async flush() {}

    close() {}
  }

  globalThis.AudioData = FakeAudioData;
  globalThis.AudioEncoder = FakeAudioEncoder;
})();
