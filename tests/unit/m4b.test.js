import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it } from "vitest";

import { audioSpecificConfig } from "../../site/assets/js/app/synthesis/m4b/asc.js";
import {
  ByteWriter,
  box,
  fullBox,
  ilstItem,
} from "../../site/assets/js/app/synthesis/m4b/bits.js";
import {
  assembleSectionAudio,
  assembleAudiobook,
} from "../../site/assets/js/app/synthesis/m4b/assemble.js";
import {
  createAacEncoder,
  stripAdts,
} from "../../site/assets/js/app/synthesis/m4b/encode.js";
import { buildM4B, runLength } from "../../site/assets/js/app/synthesis/m4b/muxer.js";

if (!globalThis.Blob) globalThis.Blob = /** @type {any} */ (NodeBlob);

/** Fake AAC frames: fixed-size deterministic payloads. */
function fakeFrames(count, durationSamples = 1024) {
  return Array.from({ length: count }, (_, index) => ({
    data: new Uint8Array(16).fill(index % 256),
    durationSamples,
  }));
}

/**
 * Walk top-level boxes and nested containers into entry lists.
 */
const CONTAINERS = [
  "moov",
  "trak",
  "mdia",
  "minf",
  "stbl",
  "udta",
  "dinf",
  "tref",
  "meta",
  "ilst",
];

function walk(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  function step(offset, end) {
    /** @type {{ offset: number, size: number, type: string, children: any[] }[]} */
    const entries = [];
    while (offset < end - 7) {
      const size = view.getUint32(offset);
      const type = String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7],
      );
      const entry = { offset, size, type, children: [] };
      if (CONTAINERS.includes(type)) {
        const body = offset + 8 + (type === "meta" ? 4 : 0);
        entry.children = step(body, offset + size);
      }
      entries.push(entry);
      offset += size;
    }
    return entries;
  }

  return step(0, bytes.length);
}

/**
 * @param {any[]} entries
 * @param {string} type
 */
function findBox(entries, type) {
  return entries.find((entry) => entry.type === type);
}

/** Collect a subtree's leaf box types in order. */
function leafTypes(entry) {
  if (!entry.children.length) return [entry.type];
  return entry.children.flatMap((child) => leafTypes(child));
}

describe("audio specific config", () => {
  it("matches FFmpeg's 24 kHz mono output", () => {
    expect([...audioSpecificConfig(24000, 1)]).toEqual([0x13, 0x08]);
  });

  it("encodes 44.1 kHz stereo", () => {
    expect([...audioSpecificConfig(44100, 2)]).toEqual([0x12, 0x10]);
  });

  it("escapes non-table sample rates", () => {
    const asc = audioSpecificConfig(23456, 1);
    expect(asc).toHaveLength(5);
  });
});

describe("bit primitives", () => {
  it("writes boxes with computed sizes", () => {
    const payload = box("abcd", new Uint8Array([1, 2, 3]));
    expect([...payload.slice(0, 4)]).toEqual([0, 0, 0, 11]);
    expect([...payload.slice(4, 8)]).toEqual([97, 98, 99, 100]);
  });

  it("writes full boxes with version and flags", () => {
    const payload = fullBox("abcd", 1, 0x123456, new Uint8Array([9]));
    expect(payload[8]).toBe(1);
    expect([...payload.slice(9, 12)]).toEqual([0x12, 0x34, 0x56]);
  });

  it("writes iTunes metadata items", () => {
    const item = ilstItem("©nam", "Hi");
    expect([...item.slice(4, 8)]).toEqual([0xa9, 0x6e, 0x61, 0x6d]);
    expect(new TextDecoder().decode(item.slice(-2))).toBe("Hi");
  });

  it("rejects malformed fourccs", () => {
    expect(() => new ByteWriter().fourcc("toolong")).toThrow();
  });
});

describe("run-length stts", () => {
  it("collapses equal durations", () => {
    expect(runLength([1024, 1024, 768, 1024, 1024])).toEqual([
      [2, 1024],
      [1, 768],
      [2, 1024],
    ]);
  });
});

describe("m4b muxer", () => {
  const base = {
    sampleRate: 24000,
    frames: fakeFrames(4),
    asc: audioSpecificConfig(24000, 1),
    metadata: { title: "Book", author: "Ada" },
    bitrate: 64_000,
  };

  it("produces an M4B with a QuickTime chapter track", async () => {
    const blob = buildM4B({
      ...base,
      chapters: [
        { title: "One", startSample: 0 },
        { title: "Two", startSample: 2048 },
      ],
    });

    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes.slice(8, 12)).toEqual(new TextEncoder().encode("M4B "));

    const top = walk(bytes);
    const moov = findBox(top, "moov");
    expect(moov).toBeTruthy();
    expect(moov.children.map((child) => child.type)).toEqual([
      "mvhd",
      "trak",
      "trak",
      "udta",
    ]);
    expect(leafTypes(moov)).toEqual([
      "mvhd",
      "tkhd",
      "chap",
      "mdhd",
      "hdlr",
      "smhd",
      "dref",
      "stsd",
      "stts",
      "stsc",
      "stsz",
      "stco",
      "tkhd",
      "mdhd",
      "hdlr",
      "gmhd",
      "dref",
      "stsd",
      "stts",
      "stsc",
      "stsz",
      "stco",
      "hdlr",
      "©nam",
      "©ART",
      "chpl",
    ]);

    // mdat holds the four 16-byte frames plus the two chapter text samples
    // (each 2 + 3 + 12 bytes) and its header.
    const mdat = findBox(top, "mdat");
    expect(mdat.size).toBe(8 + 64 + 2 * 17);

    // Chapter titles survive in the mdat region.
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("One");
    expect(text).toContain("Two");
  });

  it("omits the chapter track and chpl when there are no chapters", async () => {
    const bytes = new Uint8Array(await (await buildM4B(base)).arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(text).not.toContain("chpl");
    expect(text).not.toContain("chap");
  });

  it("rejects empty input", () => {
    expect(() => buildM4B({ ...base, frames: [] })).toThrow();
  });
});

describe("assembly", () => {
  function fakeEncoderFactory() {
    let cursor = 0;
    return async ({ sampleRate }) => ({
      push(pcm) {
        cursor += pcm.byteLength / 2;
      },
      async flush() {
        return {
          frames: fakeFrames(Math.max(1, Math.ceil(cursor / 1024))),
          asc: audioSpecificConfig(sampleRate, 1),
          totalSamples: cursor,
        };
      },
    });
  }

  /** Streaming section source over a fixed PCM buffer. */
  function section(title, chunkCount, pcm) {
    return {
      title,
      chunkCount,
      readChunk: async () => pcm,
    };
  }

  it("builds a chaptered audiobook with the section gap", async () => {
    const pcm = new Int16Array(2048).buffer;
    const progress = [];
    const result = await assembleAudiobook(
      [section("1. Intro", 2, pcm), section("2. Method", 1, pcm)],
      {
        sampleRate: 24000,
        title: "Book",
        author: "Ada",
        gapSeconds: 1,
        onProgress: (p) => progress.push(p),
        encoderFactory: fakeEncoderFactory(),
      },
    );

    // Input duration: two 2048-sample chunks, a 1 s gap, one more chunk,
    // rounded up to whole AAC frames.
    expect(result.durationSeconds).toBeGreaterThan(1.2);
    expect(result.chapters).toEqual([
      { title: "1. Intro", startSeconds: 0 },
      { title: "2. Method", startSeconds: (2048 * 2) / 24000 + 1 },
    ]);
    expect(progress.at(-1)).toEqual({ done: 4, total: 4 });

    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("1. Intro");
    expect(text).toContain("2. Method");
  });

  it("builds a single section without chapters", async () => {
    const pcm = new Int16Array(1024).buffer;
    const result = await assembleSectionAudio(
      section("1. Intro", 1, pcm),
      { sampleRate: 24000, encoderFactory: fakeEncoderFactory() },
    );

    const text = new TextDecoder().decode(
      new Uint8Array(await result.blob.arrayBuffer()),
    );
    expect(text).not.toContain("chpl");
    expect(result.durationSeconds).toBeGreaterThan(0);
  });

  it("skips empty sections", async () => {
    const pcm = new Int16Array(1024).buffer;
    const result = await assembleAudiobook(
      [section("Empty", 0, pcm), section("Real", 1, pcm)],
      { sampleRate: 24000, encoderFactory: fakeEncoderFactory() },
    );

    expect(result.chapters).toHaveLength(1);
    expect(result.chapters[0].title).toBe("Real");
  });

  it("refuses documents with no audio", async () => {
    await expect(
      assembleAudiobook([section("Empty", 0, new ArrayBuffer(0))], {
        sampleRate: 24000,
        encoderFactory: fakeEncoderFactory(),
      }),
    ).rejects.toThrow(/No audio/);
  });

  it("fails cleanly when a checkpoint is missing", async () => {
    const pcm = new Int16Array(1024).buffer;
    await expect(
      assembleAudiobook(
        [
          {
            title: "Gappy",
            chunkCount: 2,
            readChunk: async (index) => (index === 0 ? pcm : null),
          },
        ],
        { sampleRate: 24000, encoderFactory: fakeEncoderFactory() },
      ),
    ).rejects.toMatchObject({ code: "checkpoint_missing" });
  });

  it("streams chunks one at a time", async () => {
    const pcm = new Int16Array(1024).buffer;
    let live = 0;
    let peak = 0;
    await assembleAudiobook(
      [
        {
          title: "S",
          chunkCount: 3,
          readChunk: async () => {
            live += 1;
            peak = Math.max(peak, live);
            await new Promise((resolve) => setTimeout(resolve, 0));
            live -= 1;
            return pcm;
          },
        },
      ],
      { sampleRate: 24000, encoderFactory: fakeEncoderFactory() },
    );
    // A preloaded-array API would show 3 concurrent buffers.
    expect(peak).toBe(1);
  });
});

async function blobToArray(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

describe("muxed output parses with mediabunny", () => {
  it("exposes an AAC track with the expected samples", async () => {
    const { Input, Mp4OutputFormat, BufferSource, ALL_FORMATS } = await import(
      "mediabunny"
    );
    const blob = buildM4B({
      sampleRate: 24000,
      frames: fakeFrames(6),
      chapters: [
        { title: "Part one", startSample: 0 },
        { title: "Part two", startSample: 3072 },
      ],
      asc: audioSpecificConfig(24000, 1),
      metadata: { title: "T" },
    });

    const input = new Input({
      source: new BufferSource(await blob.arrayBuffer()),
      formats: ALL_FORMATS,
    });
    const format = await input.getFormat();
    expect(format.name.toLowerCase()).toContain("mp4");

    const track = await input.getPrimaryAudioTrack();
    expect(track?.codec).toBe("aac");
    expect(track?.sampleRate).toBe(24000);
  });
});

describe("adts stripping", () => {
  function adtsFrame(payload, { crc = false } = {}) {
    const headerSize = crc ? 9 : 7;
    const length = headerSize + payload.length;
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    view.setUint16(0, 0xfff0 | (crc ? 0 : 1)); // syncword + protection bit
    bytes[1] = (bytes[1] & 0xf0) | (crc ? 0 : 1);
    bytes[3] = (length >> 11) & 0x03;
    bytes[4] = (length >> 3) & 0xff;
    bytes[5] = ((length & 0x07) << 5) | 0x01; // one data block
    bytes.set(payload, headerSize);
    return bytes;
  }

  it("splits concatenated frames and drops headers", () => {
    const a = adtsFrame(new Uint8Array([1, 2, 3]));
    const b = adtsFrame(new Uint8Array([4, 5]), { crc: true });
    const stream = new Uint8Array([...a, ...b]);

    const frames = stripAdts(stream);
    expect(frames).toHaveLength(2);
    expect([...frames[0]]).toEqual([1, 2, 3]);
    expect([...frames[1]]).toEqual([4, 5]);
  });

  it("rejects garbage", () => {
    expect(() => stripAdts(new Uint8Array(64).fill(1))).toThrow(/ADTS/);
  });

  it("rejects truncated frames", () => {
    const frame = adtsFrame(new Uint8Array(64).fill(9));
    expect(() => stripAdts(frame.slice(0, 10))).toThrow(/Truncated/);
  });
});

describe("aac encoder (real FDK wasm fallback)", () => {
  it("encodes a real sine wave into decodable AAC frames", async () => {
    const sampleRate = 24000;
    const seconds = 1;
    const samples = sampleRate * seconds;
    const pcm = new Int16Array(samples);
    for (let i = 0; i < samples; i += 1) {
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
    }

    const encoder = await createAacEncoder({ sampleRate, bitrate: 64_000 });
    encoder.push(pcm.buffer);
    const encoded = await encoder.flush();

    // ~1 s of audio in 1024-sample frames; FDK's flush adds its encoder
    // delay (~2048 priming samples) to the output, hence the slack.
    const totalSamples = encoded.frames.reduce(
      (sum, frame) => sum + frame.durationSamples,
      0,
    );
    expect(totalSamples / sampleRate).toBeGreaterThan(seconds);
    expect(totalSamples / sampleRate).toBeLessThan(seconds + 0.2);
    expect(encoded.asc).toEqual(new Uint8Array([0x13, 0x08]));

    const blob = buildM4B({
      sampleRate,
      frames: encoded.frames,
      chapters: [{ title: "Tone", startSample: 0 }],
      asc: encoded.asc,
      metadata: { title: "Sine", author: "FDK" },
      bitrate: 64_000,
    });

    const { Input, ALL_FORMATS, BufferSource, EncodedPacketSink } =
      await import("mediabunny");
    const input = new Input({
      source: new BufferSource(await blob.arrayBuffer()),
      formats: ALL_FORMATS,
    });
    const track = await input.getPrimaryAudioTrack();
    expect(track?.codec).toBe("aac");
    expect(track?.sampleRate).toBe(24000);

    // The stream parses: mediabunny reads every packet back. (Packet-level
    // durations are not populated by this read path.)
    const sink = new EncodedPacketSink(track);
    let packetCount = 0;
    for await (const packet of sink.packets()) {
      expect(packet.data.length).toBeGreaterThan(0);
      packetCount += 1;
    }
    expect(packetCount).toBeGreaterThan(10);
  }, 30_000);
});
