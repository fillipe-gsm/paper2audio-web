/**
 * Minimal M4B (audiobook MP4) muxer.
 *
 * Purpose-built for one known-good encoder output — AAC-LC frames from
 * WebCodecs — plus a QuickTime chapter track, the layout Apple's players
 * expect for audiobook chapters. Mirrors FFmpeg's ipod muxer structure
 * (validated against its output): audio track, optional chapter text track
 * referenced through 'tref/chap', a Nero 'chpl' for non-Apple players, and
 * iTunes 'ilst' metadata. No video, no edit lists, one chunk per track.
 */
import {
  ByteWriter,
  ENCD_TRAILER,
  GENERIC_MEDIA_HEADER,
  META_HANDLER,
  TEXT_SAMPLE_DESCRIPTION,
  UNITY_MATRIX,
  box,
  fullBox,
  ilstItem,
  utf8,
} from "./bits.js";
import { audioSpecificConfig } from "./asc.js";

/**
 * @typedef {Object} AacFrame
 * @property {Uint8Array} data
 * @property {number} durationSamples
 */

/**
 * @typedef {Object} Chapter
 * @property {string} title
 * @property {number} startSample in the audio media timescale
 */

/**
 * @typedef {Object} M4BMeta
 * @property {string} [title]
 * @property {string} [author]
 */

/**
 * @typedef {Object} MuxOptions
 * @property {number} sampleRate
 * @property {AacFrame[]} frames AAC frames in playback order
 * @property {Chapter[]} chapters [] means: plain audiobook, no chapter track
 * @property {Uint8Array} asc AudioSpecificConfig bytes
 * @property {M4BMeta} [metadata]
 * @property {number} [bitrate] configured encoder bitrate (max)
 */

/**
 * Compress a list of durations into (count, duration) runs.
 *
 * @param {number[]} durations
 * @returns {number[][]} [count, duration][]
 */
export function runLength(durations) {
  /** @type {number[][]} */
  const runs = [];

  for (const duration of durations) {
    const last = runs[runs.length - 1];

    if (last && last[1] === duration) {
      last[0] += 1;
    } else {
      runs.push([1, duration]);
    }
  }

  return runs;
}

/**
 * AudioSpecificConfig fallback for encoders that don't report one.
 *
 * @param {number} sampleRate
 * @param {number} channels
 * @returns {Uint8Array}
 */
export function defaultAsc(sampleRate, channels) {
  return audioSpecificConfig(sampleRate, channels);
}

/**
 * @param {MuxOptions} options
 * @returns {Blob}
 */
export function buildM4B(options) {
  const { sampleRate, frames, chapters = [], asc, metadata = {} } = options;
  const bitrate = options.bitrate ?? 64_000;

  if (!sampleRate || sampleRate <= 0) {
    throw new Error("M4B assembly needs a positive sample rate");
  }
  if (frames.length === 0) {
    throw new Error("M4B assembly needs at least one audio frame");
  }
  if (frames.some((frame) => !frame.durationSamples || frame.durationSamples < 1)) {
    throw new Error("M4B assembly needs positive frame durations");
  }

  const totalSamples = frames.reduce(
    (sum, frame) => sum + frame.durationSamples,
    0,
  );
  const durationMs = Math.ceil((totalSamples / sampleRate) * 1000);
  const avgBitrate = Math.round(
    (frames.reduce((sum, frame) => sum + frame.data.length, 0) * 8 * sampleRate) /
      totalSamples,
  );

  /** @type {Uint8Array[]} */
  const frameParts = frames.map((frame) => frame.data);
  const frameSizes = frames.map((frame) => frame.data.length);
  const frameDurations = frames.map((frame) => frame.durationSamples);

  const hasChapters = chapters.length > 0;
  const chapterTrackId = 2;
  const nextTrackId = hasChapters ? 3 : 2;

  // Chapter text samples live at the end of mdat, right after the audio.
  const chapterSamples = hasChapters
    ? chapters.map((chapter, index) => {
        const next = chapters[index + 1];
        const endSample = next ? next.startSample : totalSamples;
        const durationMs = Math.max(
          1,
          Math.round(((endSample - chapter.startSample) / sampleRate) * 1000),
        );
        return { sample: chapterTextSample(chapter.title), durationMs };
      })
    : [];

  const ftyp = box(
    "ftyp",
    new ByteWriter().fourcc("M4B ").u32(512).fourcc("M4B ").fourcc("isom").fourcc("iso2").toBytes(),
  );

  /** @param {number} audioChunkOffset @param {number} chapterChunkOffset */
  function buildMoov(audioChunkOffset, chapterChunkOffset) {
    const audioStbl = audioSampleTable({
      sampleRate,
      frameSizes,
      frameDurations,
      offset: audioChunkOffset,
      asc,
      maxBitrate: bitrate,
      avgBitrate,
      totalSamples,
    });

    const audioTrak = box(
      "trak",
      tkhd({
        id: 1,
        durationMs: durationMs,
        volume: 0x0100,
        flags: 0x3,
      }),
      hasChapters
        ? box("tref", box("chap", new ByteWriter().u32(chapterTrackId).toBytes()))
        : null,
      box(
        "mdia",
        mdhd({ timescale: sampleRate, duration: totalSamples }),
        hdlr("soun", "SoundHandler"),
        box(
          "minf",
          fullBox("smhd", 0, 0, new ByteWriter().u16(0).u16(0).toBytes()),
          dataInformationBox(),
          box("stbl", ...audioStbl),
        ),
      ),
    );

    /** @type {Uint8Array[]} */
    const moovChildren = [mvhd(durationMs, nextTrackId), audioTrak];

    if (hasChapters) {
      moovChildren.push(
        chapterTrak({
          durationMs,
          samples: chapterSamples,
          offset: chapterChunkOffset,
        }),
      );
    }

    const udta = metadataBox(metadata, { chapters, totalSamples, sampleRate });
    if (udta) moovChildren.push(udta);

    return box("moov", .../** @type {Uint8Array[]} */ (moovChildren));
  }

  // Pass 1: moov size with placeholder offsets. Pass 2: real offsets. The
  // size cannot change between passes because offsets are fixed-width.
  const moovSized = buildMoov(0, 0);
  const mdatDataOffset = ftyp.length + moovSized.length + 8;
  let chapterChunkOffset = 0;
  if (hasChapters) {
    const audioDataBytes = frameSizes.reduce((sum, size) => sum + size, 0);
    chapterChunkOffset = mdatDataOffset + audioDataBytes;
  }
  const moov = buildMoov(mdatDataOffset, chapterChunkOffset);

  const mdatDataBytes =
    frameSizes.reduce((sum, size) => sum + size, 0) +
    chapterSamples.reduce((sum, entry) => sum + entry.sample.length, 0);
  const mdatHeader = new ByteWriter()
    .u32(8 + mdatDataBytes)
    .fourcc("mdat")
    .toBytes();

  return new Blob(
    [
      ftyp,
      moov,
      mdatHeader,
      .../** @type {BlobPart[]} */ (
        [...frameParts, ...chapterSamples.map((entry) => entry.sample)]
      ),
    ],
    { type: "audio/mp4" },
  );
}

/**
 * @param {number} durationMs
 * @param {number} nextTrackId
 * @returns {Uint8Array}
 */
function mvhd(durationMs, nextTrackId) {
  return fullBox(
    "mvhd",
    0,
    0,
    new ByteWriter()
      .u32(0) // creation
      .u32(0) // modification
      .u32(1000) // timescale
      .u32(durationMs)
      .u32(0x00010000) // rate
      .u16(0x0100) // volume
      .u16(0) // reserved
      .u32(0)
      .u32(0)
      .bytes(UNITY_MATRIX)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(0)
      .u32(nextTrackId)
      .toBytes(),
  );
}

/**
 * @param {{ id: number, durationMs: number, volume: number, flags: number }} options
 * @returns {Uint8Array}
 */
function tkhd(options) {
  return fullBox(
    "tkhd",
    0,
    options.flags,
    new ByteWriter()
      .u32(0) // creation
      .u32(0) // modification
      .u32(options.id)
      .u32(0) // reserved
      .u32(options.durationMs)
      .u32(0)
      .u32(0) // reserved
      .u16(0) // layer
      .u16(0) // alternate group
      .u16(options.volume)
      .u16(0) // reserved
      .bytes(UNITY_MATRIX)
      .u32(0) // width
      .u32(0) // height
      .toBytes(),
  );
}

/**
 * @param {{ timescale: number, duration: number }} options
 * @returns {Uint8Array}
 */
function mdhd(options) {
  return fullBox(
    "mdhd",
    0,
    0,
    new ByteWriter()
      .u32(0)
      .u32(0)
      .u32(options.timescale)
      .u32(options.duration)
      .u16(0x55c4) // language 'und'
      .u16(0)
      .toBytes(),
  );
}

/**
 * @param {string} handlerType
 * @param {string} name
 * @returns {Uint8Array}
 */
function hdlr(handlerType, name) {
  return fullBox(
    "hdlr",
    0,
    0,
    new ByteWriter()
      .u32(0) // pre_defined
      .fourcc(handlerType)
      .u32(0)
      .u32(0)
      .u32(0)
      .bytes(utf8(name))
      .u8(0) // NUL terminator
      .toBytes(),
  );
}

/** @returns {Uint8Array} */
function dataInformationBox() {
  return box(
    "dinf",
    fullBox(
      "dref",
      0,
      0,
      new ByteWriter().u32(1).toBytes(),
      fullBox("url ", 0, 1, new ByteWriter().toBytes()), // self-contained reference
    ),
  );
}

/**
 * Audio sample table: stsd (mp4a + esds), stts, stsc, stsz, stco.
 *
 * @param {{
 *   sampleRate: number,
 *   frameSizes: number[],
 *   frameDurations: number[],
 *   offset: number,
 *   asc: Uint8Array,
 *   maxBitrate: number,
 *   avgBitrate: number,
 *   totalSamples: number,
 * }} options
 * @returns {Uint8Array[]}
 */
function audioSampleTable(options) {
  const { sampleRate, frameSizes, frameDurations, offset, asc } = options;
  const channelCount = 1;
  const sampleSize = 16;

  const esds = elementaryStreamDescriptor({
    trackId: 1,
    asc,
    maxBitrate: options.maxBitrate,
    avgBitrate: options.avgBitrate,
  });

  const mp4aBody = new ByteWriter()
    .bytes(new Uint8Array(6)) // reserved
    .u16(1) // data reference index
    .u16(0) // version
    .u16(0) // revision
    .u32(0) // vendor
    .u16(channelCount)
    .u16(sampleSize)
    .u16(0) // compression id
    .u16(0) // packet size
    .u32(sampleRate * 0x10000) // 16.16 fixed point
    .toBytes();

  const stsd = fullBox(
    "stsd",
    0,
    0,
    new ByteWriter().u32(1).toBytes(),
    box("mp4a", mp4aBody, esds),
  );

  const stts = timeToSampleBox(frameDurations);
  const stsc = fullBox(
    "stsc",
    0,
    0,
    new ByteWriter().u32(1).u32(1).u32(frameSizes.length).u32(1).toBytes(),
  );
  const stsz = sampleSizeBox(frameSizes);
  const stco = chunkOffsetBox(offset);

  return [stsd, stts, stsc, stsz, stco];
}

/**
 * @param {{
 *   trackId: number,
 *   asc: Uint8Array,
 *   maxBitrate: number,
 *   avgBitrate: number,
 * }} options
 * @returns {Uint8Array}
 */
function elementaryStreamDescriptor(options) {
  const decoderSpecificInfo = descriptor(0x05, options.asc);
  const decoderConfigDescriptor = descriptor(0x04, [
    new ByteWriter()
      .u8(0x40) // objectTypeIndication: MPEG-4 AAC
      .u8(0x15) // streamType: audio, upstream=1
      .u24(0) // bufferSizeDB
      .u32(options.maxBitrate)
      .u32(options.avgBitrate)
      .bytes(decoderSpecificInfo)
      .toBytes(),
  ]);
  const esDescriptor = descriptor(0x03, [
    new ByteWriter()
      .u16(options.trackId) // ES_ID
      .u8(0) // flags
      .bytes(decoderConfigDescriptor)
      .bytes(descriptor(0x06, [new Uint8Array([0x02])])) // SL config
      .toBytes(),
  ]);

  return fullBox("esds", 0, 0, esDescriptor);
}

/**
 * MPEG-4 descriptor with FFmpeg's 4-byte extended length form.
 *
 * @param {number} tag
 * @param {Uint8Array[]} payloads
 * @returns {Uint8Array}
 */
function descriptor(
  tag,
  /** @type {Uint8Array | Uint8Array[]} */ payloads,
) {
  // Accept either a single buffer or a list of buffers.
  const parts = payloads instanceof Uint8Array ? [payloads] : payloads;
  const payloadLength = parts.reduce(
    (sum, payload) => sum + payload.length,
    0,
  );
  const writer = new ByteWriter().u8(tag).u8(0x80).u8(0x80).u8(0x80).u8(payloadLength);
  for (const payload of parts) writer.bytes(payload);
  return writer.toBytes();
}

/**
 * @param {number[]} durations
 * @returns {Uint8Array}
 */
function timeToSampleBox(durations) {
  const runs = runLength(durations);
  const writer = new ByteWriter().u32(runs.length);

  for (const [count, duration] of runs) {
    writer.u32(count).u32(duration);
  }

  return fullBox("stts", 0, 0, writer.toBytes());
}

/**
 * Fixed-size samples write no per-sample table (FFmpeg does the same).
 *
 * @param {number[]} sizes
 * @returns {Uint8Array}
 */
function sampleSizeBox(sizes) {
  const uniform = sizes.every((size) => size === sizes[0]);

  if (uniform) {
    return fullBox(
      "stsz",
      0,
      0,
      new ByteWriter().u32(sizes[0]).u32(sizes.length).toBytes(),
    );
  }

  const writer = new ByteWriter().u32(0).u32(sizes.length);
  for (const size of sizes) writer.u32(size);

  return fullBox("stsz", 0, 0, writer.toBytes());
}

/**
 * @param {number} offset
 * @returns {Uint8Array}
 */
function chunkOffsetBox(offset) {
  return fullBox("stco", 0, 0, new ByteWriter().u32(1).u32(offset).toBytes());
}

/**
 * QuickTime chapter text track, byte-layout per FFmpeg's ipod muxer.
 *
 * @param {{
 *   durationMs: number,
 *   samples: { sample: Uint8Array, durationMs: number }[],
 *   offset: number,
 * }} options
 * @returns {Uint8Array}
 */
function chapterTrak(options) {
  const { samples, offset } = options;
  // The chapter track's duration is the sum of its sample durations, so the
  // tables stay consistent under per-chapter rounding.
  const trackDurationMs = samples.reduce(
    (sum, entry) => sum + entry.durationMs,
    0,
  );

  const stbl = box(
    "stbl",
    // The constant QuickTime text sample description.
    TEXT_SAMPLE_DESCRIPTION,
    timeToSampleBox(samples.map((entry) => entry.durationMs)),
    fullBox(
      "stsc",
      0,
      0,
      new ByteWriter().u32(1).u32(1).u32(samples.length).u32(1).toBytes(),
    ),
    sampleSizeBox(samples.map((entry) => entry.sample.length)),
    chunkOffsetBox(offset),
  );

  return box(
    "trak",
    tkhd({ id: 2, durationMs: trackDurationMs, volume: 0, flags: 0x2 }),
    box(
      "mdia",
      mdhd({ timescale: 1000, duration: trackDurationMs }),
      hdlr("text", "SubtitleHandler"),
      box(
        "minf",
        // Constant generic media header (gmin + inline text description).
        GENERIC_MEDIA_HEADER,
        dataInformationBox(),
        stbl,
      ),
    ),
  );
}

/**
 * QuickTime chapter text sample: 2-byte length + UTF-8 title + 'encd'.
 *
 * @param {string} title
 * @returns {Uint8Array}
 */
function chapterTextSample(title) {
  const text = utf8(title);
  if (text.length > 0xffff) {
    throw new Error(`Chapter title too long: ${title.slice(0, 40)}`);
  }

  return new ByteWriter()
    .u16(text.length)
    .bytes(text)
    .bytes(ENCD_TRAILER)
    .toBytes();
}

/**
 * iTunes metadata plus a Nero 'chpl' copy of the chapters for non-Apple
 * players.
 *
 * @param {M4BMeta} metadata
 * @param {{ chapters: Chapter[], totalSamples: number, sampleRate: number }} audio
 * @returns {Uint8Array | null}
 */
function metadataBox(metadata, audio) {
  /** @type {Uint8Array[]} */
  const children = [];

  const { title, author } = metadata;
  if (title || author) {
    /** @type {Uint8Array[]} */
    const items = [];
    if (title) items.push(ilstItem("©nam", title));
    if (author) items.push(ilstItem("©ART", author));
    children.push(
      fullBox("meta", 0, 0, META_HANDLER, box("ilst", ...items)),
    );
  }

  if (audio.chapters.length > 0) {
    children.push(neroChapters(audio.chapters, audio.totalSamples, audio.sampleRate));
  }

  if (children.length === 0) return null;

  return box("udta", .../** @type {Uint8Array[]} */ (children));
}

/**
 * @param {Chapter[]} chapters
 * @param {number} totalSamples
 * @param {number} sampleRate
 * @returns {Uint8Array}
 */
function neroChapters(chapters, totalSamples, sampleRate) {
  const writer = new ByteWriter().u8(1).u24(0).u32(0).u8(chapters.length);

  // Nero chpl entries carry the start time only, in 100-ns units.
  chapters.forEach((chapter) => {
    const startHundredNs = Math.round((chapter.startSample / sampleRate) * 1e7);
    const text = utf8(chapter.title);

    writer.u64(BigInt(startHundredNs)).u8(text.length).bytes(text);
  });

  return box("chpl", writer.toBytes());
}
