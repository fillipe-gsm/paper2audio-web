/**
 * WAV assembly from headerless int16 PCM parts.
 *
 * Chunks are stored as raw int16 mono PCM in IndexedDB; the WAV container is
 * written once, at assembly time, as a Blob so the browser can keep the
 * large payload off the JS heap.
 */

const HEADER_BYTES = 44;

/**
 * @param {number} sampleCount total int16 samples across all parts
 * @param {number} sampleRate
 * @returns {ArrayBuffer} a RIFF/WAVE header for a mono 16-bit file
 */
export function wavHeader(sampleCount, sampleRate) {
  const dataBytes = sampleCount * 2;
  const header = new ArrayBuffer(HEADER_BYTES);
  const view = new DataView(header);
  const write = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  write(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  write(36, "data");
  view.setUint32(40, dataBytes, true);
  return header;
}

/**
 * @param {ArrayBuffer[]} parts headerless int16 mono PCM buffers
 * @param {number} sampleRate
 * @returns {Blob}
 */
export function wavBlobFromPcmParts(parts, sampleRate) {
  const sampleCount = parts.reduce((sum, part) => sum + part.byteLength / 2, 0);
  return new Blob([wavHeader(sampleCount, sampleRate), ...parts], {
    type: "audio/wav",
  });
}

/**
 * Convert a mono float32 signal to the int16 PCM used for storage.
 *
 * @param {Float32Array} audio
 * @returns {ArrayBuffer}
 */
export function toInt16Pcm(audio) {
  const pcm = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, audio[i]));
    pcm[i] = /** @type {number} */ (Math.round(sample * 0x7fff));
  }
  return pcm.buffer;
}
