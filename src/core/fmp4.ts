// Fragmented MP4 for Media Source Extensions (C-15.4): Matroska tracks rewrapped, not re-encoded. One init segment per
// track (ftyp + moov) and one moof + mdat per fragment. Video goes from H.264, HEVC or AV1 Matroska tracks (the same
// bitstream as MP4's); audio from AAC, Opus or MP3. Pure byte building, so it is unit tested.
import type { Frame, MkvTrack } from "./mkv";

// ---- Boxes --------------------------------------------------------------------------------------------------------

type Part = Uint8Array | number[];

const bytes = (p: Part) => (p instanceof Uint8Array ? p : Uint8Array.from(p));

function concat(parts: Part[]): Uint8Array {
  const list = parts.map(bytes);
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of list) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const u8 = (n: number) => [n & 255];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u24 = (n: number) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n >>> 0)];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

export function box(type: string, ...parts: Part[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
}

const fullBox = (type: string, version: number, flags: number, ...parts: Part[]) => box(type, u8(version), u24(flags), ...parts);

const MATRIX = [
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x00010000),
  ...u32(0),
  ...u32(0),
  ...u32(0),
  ...u32(0x40000000),
];

// ---- Tracks -------------------------------------------------------------------------------------------------------

export interface Mp4Track {
  kind: "video" | "audio";
  /** For SourceBuffer: `video/mp4; codecs="avc1.64001f"`. */
  mime: string;
  timescale: number;
  /** The sample entry (avc1, hvc1, av01, mp4a or Opus box). */
  entry: Uint8Array;
  width: number;
  height: number;
  /** Samples per frame for audio codecs with fixed frames (AAC 1024, MP3 1152 or 576); 0 when it varies (Opus). */
  frameSamples: number;
}

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

/** The MP4 form of a Matroska track, or null when Kino can't rewrap it (its codec, or missing setup data). */
export function mp4TrackFor(t: MkvTrack): Mp4Track | null {
  if (t.unreadable || t.zlib) return null;
  const cp = t.codecPrivate;
  if (t.kind === "video") {
    if (t.width <= 0 || t.height <= 0) return null;
    const visual = (type: string, config: Uint8Array) => visualEntry(type, t, config);
    if (t.codecId === "V_MPEG4/ISO/AVC" && cp && cp.length >= 7 && cp[0] === 1)
      return video(t, `avc1.${hex2(cp[1]!)}${hex2(cp[2]!)}${hex2(cp[3]!)}`, visual("avc1", box("avcC", cp)));
    if (t.codecId === "V_MPEGH/ISO/HEVC" && cp && cp.length >= 23) return video(t, hevcCodec(cp), visual("hvc1", box("hvcC", cp)));
    if (t.codecId === "V_AV1" && cp && cp.length >= 4 && cp[0] === 0x81) return video(t, av1Codec(cp), visual("av01", box("av1C", cp)));
    return null;
  }
  if (t.kind === "audio") {
    const channels = Math.max(1, t.channels);
    if (t.codecId.startsWith("A_AAC")) {
      const asc = cp && cp.length >= 2 ? cp : aacConfigFor(t);
      if (!asc) return null;
      const { objectType, rate } = readAsc(asc);
      if (!rate) return null;
      return audio(`mp4a.40.${objectType}`, rate, 1024, audioEntry("mp4a", channels, rate, esds(0x40, asc)));
    }
    if (t.codecId === "A_OPUS" && cp && cp.length >= 19 && new TextDecoder().decode(cp.subarray(0, 8)) === "OpusHead")
      return audio("opus", 48000, 0, audioEntry("Opus", channels, 48000, dOps(cp)));
    if (t.codecId === "A_MPEG/L3") {
      const rate = Math.round(t.sampleRate) || 44100;
      return audio("mp3", rate, rate < 32000 ? 576 : 1152, audioEntry("mp4a", channels, rate, esds(0x6b, null)));
    }
  }
  return null;
}

const video = (t: MkvTrack, codec: string, entry: Uint8Array): Mp4Track => ({
  kind: "video",
  mime: `video/mp4; codecs="${codec}"`,
  timescale: 90000,
  entry,
  width: t.width,
  height: t.height,
  frameSamples: 0,
});

const audio = (codec: string, rate: number, frameSamples: number, entry: Uint8Array): Mp4Track => ({
  kind: "audio",
  mime: `audio/mp4; codecs="${codec}"`,
  timescale: rate,
  entry,
  width: 0,
  height: 0,
  frameSamples,
});

function visualEntry(type: string, t: MkvTrack, config: Uint8Array): Uint8Array {
  // Non-square pixels (DisplayWidth/Height differ from the pixel size): a pasp box says so.
  const h = t.displayWidth * t.height;
  const v = t.displayHeight * t.width;
  const g = gcd(h, v) || 1;
  const pasp = h && v && h !== v ? box("pasp", u32(h / g), u32(v / g)) : new Uint8Array(0);
  return box(
    type,
    [0, 0, 0, 0, 0, 0],
    u16(1), // data reference index
    u16(0),
    u16(0),
    u32(0),
    u32(0),
    u32(0),
    u16(t.width),
    u16(t.height),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1), // frame count
    new Uint8Array(32), // compressor name
    u16(0x0018),
    u16(0xffff),
    config,
    pasp,
  );
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

function audioEntry(type: string, channels: number, rate: number, config: Uint8Array): Uint8Array {
  return box(
    type,
    [0, 0, 0, 0, 0, 0],
    u16(1),
    u32(0),
    u32(0),
    u16(channels),
    u16(16),
    u16(0),
    u16(0),
    u32(Math.min(rate, 65535) * 65536),
    config,
  );
}

/** An MPEG-4 descriptor: tag, a 4-byte length, the body. */
const descriptor = (tag: number, body: Uint8Array) => {
  const n = body.length;
  return concat([[tag, 0x80 | ((n >> 21) & 0x7f), 0x80 | ((n >> 14) & 0x7f), 0x80 | ((n >> 7) & 0x7f), n & 0x7f], body]);
};

function esds(objectType: number, specific: Uint8Array | null): Uint8Array {
  const dsi = specific ? descriptor(0x05, specific) : new Uint8Array(0);
  const dcd = descriptor(0x04, concat([[objectType, 0x15], u24(0), u32(0), u32(0), dsi]));
  const es = descriptor(0x03, concat([u16(0), [0], dcd, descriptor(0x06, Uint8Array.of(0x02))]));
  return fullBox("esds", 0, 0, es);
}

/** Opus in MP4 (dOps) from Matroska's OpusHead: the same fields, big-endian, without the magic. */
function dOps(head: Uint8Array): Uint8Array {
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const channels = head[9]!;
  const family = head[18]!;
  const mapping = family !== 0 ? Array.from(head.subarray(19, 21 + channels)) : [];
  return box(
    "dOps",
    [0, channels],
    u16(dv.getUint16(10, true)),
    u32(dv.getUint32(12, true)),
    u16(dv.getInt16(16, true) & 0xffff),
    [family],
    mapping,
  );
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** The object type and sample rate an AudioSpecificConfig gives. */
export function readAsc(asc: Uint8Array): { objectType: number; rate: number } {
  let objectType = asc[0]! >> 3;
  let bit = 5;
  const bits = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = (v << 1) | ((asc[bit >> 3]! >> (7 - (bit & 7))) & 1);
    return v;
  };
  if (objectType === 31) objectType = 32 + bits(6);
  const index = bits(4);
  const rate = index === 15 ? bits(24) : (AAC_RATES[index] ?? 0);
  return { objectType, rate };
}

/** Old Matroska AAC tracks ("A_AAC/MPEG4/LC") carry no AudioSpecificConfig: it is built from the codec id. */
function aacConfigFor(t: MkvTrack): Uint8Array | null {
  const profile = /MAIN$/.test(t.codecId)
    ? 1
    : /LC\/SBR$/.test(t.codecId)
      ? 5
      : /SSR$/.test(t.codecId)
        ? 3
        : /LTP$/.test(t.codecId)
          ? 4
          : 2;
  const index = AAC_RATES.indexOf(Math.round(t.sampleRate));
  if (index < 0) return null;
  const objectType = profile === 5 ? 2 : profile; // HE-AAC: the core is LC; the decoder finds SBR itself
  return Uint8Array.of((objectType << 3) | (index >> 1), ((index & 1) << 7) | ((Math.min(t.channels, 7) & 15) << 3));
}

/** The RFC 6381 codec string of an hvcC. */
export function hevcCodec(c: Uint8Array): string {
  const space = ["", "A", "B", "C"][c[1]! >> 6]!;
  const tier = (c[1]! >> 5) & 1 ? "H" : "L";
  const profile = c[1]! & 0x1f;
  let compat = ((c[2]! << 24) | (c[3]! << 16) | (c[4]! << 8) | c[5]!) >>> 0;
  let reversed = 0;
  for (let i = 0; i < 32; i++, compat >>>= 1) reversed = ((reversed << 1) | (compat & 1)) >>> 0;
  const constraints = Array.from(c.subarray(6, 12));
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop();
  const level = c[12]!;
  return [
    `hvc1.${space}${profile}`,
    reversed.toString(16).toUpperCase(),
    `${tier}${level}`,
    ...constraints.map((b) => b.toString(16).toUpperCase()),
  ].join(".");
}

/** The codec string of an av1C: av01.<profile>.<level><tier>.<bit depth>. */
export function av1Codec(c: Uint8Array): string {
  const profile = c[1]! >> 5;
  const level = c[1]! & 0x1f;
  const tier = (c[2]! >> 7) & 1 ? "H" : "M";
  const high = (c[2]! >> 6) & 1;
  const twelve = (c[2]! >> 5) & 1;
  const depth = high ? (profile === 2 && twelve ? 12 : 10) : 8;
  return `av01.${profile}.${String(level).padStart(2, "0")}${tier}.${String(depth).padStart(2, "0")}`;
}

// ---- Init and media segments --------------------------------------------------------------------------------------

/** ftyp + moov for one track (id 1), with no samples: they come in fragments. */
export function initSegment(t: Mp4Track): Uint8Array {
  const isVideo = t.kind === "video";
  const ftyp = box("ftyp", ascii("isom"), u32(0x200), ascii("isomiso6mp41"), isVideo ? ascii("avc1") : []);
  const mvhd = fullBox(
    "mvhd",
    0,
    0,
    u32(0),
    u32(0),
    u32(1000),
    u32(0),
    u32(0x00010000),
    u16(0x0100),
    u16(0),
    u32(0),
    u32(0),
    MATRIX,
    new Uint8Array(24),
    u32(2),
  );
  const tkhd = fullBox(
    "tkhd",
    0,
    3, // enabled, in the movie
    u32(0),
    u32(0),
    u32(1), // track id
    u32(0),
    u32(0), // duration
    u32(0),
    u32(0),
    u16(0),
    u16(isVideo ? 0 : 1), // alternate group
    u16(isVideo ? 0 : 0x0100),
    u16(0),
    MATRIX,
    u32(t.width * 65536),
    u32(t.height * 65536),
  );
  const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(t.timescale), u32(0), u16(0x55c4), u16(0)); // language "und"
  const hdlr = fullBox("hdlr", 0, 0, u32(0), ascii(isVideo ? "vide" : "soun"), u32(0), u32(0), u32(0), ascii(isVideo ? "Video" : "Sound"), [
    0,
  ]);
  const header = isVideo ? fullBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)) : fullBox("smhd", 0, 0, u16(0), u16(0));
  const dinf = box("dinf", fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1)));
  const stbl = box(
    "stbl",
    fullBox("stsd", 0, 0, u32(1), t.entry),
    fullBox("stts", 0, 0, u32(0)),
    fullBox("stsc", 0, 0, u32(0)),
    fullBox("stsz", 0, 0, u32(0), u32(0)),
    fullBox("stco", 0, 0, u32(0)),
  );
  const trak = box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", header, dinf, stbl)));
  const mvex = box("mvex", fullBox("trex", 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0)));
  return concat([ftyp, box("moov", mvhd, trak, mvex)]);
}

export interface Sample {
  data: Uint8Array;
  /** In the track's timescale. */
  duration: number;
  /** Presentation minus decode time (may be negative: the trun is version 1). */
  cts: number;
  key: boolean;
}

/** moof + mdat: samples from `decodeTime` (the track's timescale) on. */
export function mediaSegment(sequence: number, decodeTime: number, samples: Sample[]): Uint8Array {
  const trunFlags = 0x000001 | 0x000100 | 0x000200 | 0x000400 | 0x000800;
  const entries: number[] = [];
  for (const s of samples)
    entries.push(...u32(s.duration), ...u32(s.data.length), ...u32(s.key ? 0x02000000 : 0x01010000), ...u32(s.cts | 0));
  const build = (offset: number) =>
    box(
      "moof",
      fullBox("mfhd", 0, 0, u32(sequence)),
      box(
        "traf",
        fullBox("tfhd", 0, 0x020000, u32(1)), // default-base-is-moof
        fullBox("tfdt", 1, 0, u64(Math.max(0, Math.round(decodeTime)))),
        fullBox("trun", 1, trunFlags, u32(samples.length), u32(offset), entries),
      ),
    );
  const size = build(0).length;
  const moof = build(size + 8);
  const mdat = box("mdat", concat(samples.map((s) => s.data)));
  return concat([moof, mdat]);
}

// ---- From Matroska frames to fragments -----------------------------------------------------------------------------

/** Samples (48 kHz) in one Opus packet, from its TOC byte (RFC 6716 §3.1). */
export function opusSamples(packet: Uint8Array): number {
  if (packet.length < 1) return 960;
  const toc = packet[0]!;
  const config = toc >> 3;
  const ms10 = config < 12 ? [10, 20, 40, 60][config & 3]! : config < 16 ? [10, 20][config & 1]! : [2.5, 5, 10, 20][config & 3]!;
  const code = toc & 3;
  const count = code === 0 ? 1 : code < 3 ? 2 : packet.length > 1 ? packet[1]! & 0x3f : 1;
  return Math.round(ms10 * 48) * count;
}

/**
 * Turns one track's frames, in file order, into fragments. Video is cut at keyframes (a fragment is a whole GOP, so
 * reordered frames stay together) and gets decode times from its sorted presentation times, so they rise and the
 * first is the GOP's earliest: composition offsets may be negative (trun version 1), as browsers accept. Audio is cut wherever it is pushed, with each frame's own length.
 */
export class Fragmenter {
  private pending: Frame[] = [];
  private sequence = 1;
  private lastDuration = 0;
  private waitingForKey = true;

  constructor(
    readonly track: Mp4Track,
    private readonly frameNs: number | null,
  ) {}

  /** After a seek: what was pending goes, and video waits for a keyframe. */
  reset() {
    this.pending = [];
    this.waitingForKey = true;
  }

  private ticks = (ns: number) => (ns * this.track.timescale) / 1e9;

  /** Adds frames; returns the fragments that are complete. */
  push(frames: Frame[]): Uint8Array[] {
    if (this.track.kind === "audio") {
      const out = frames.length ? [this.audioFragment(frames)] : [];
      return out;
    }
    const out: Uint8Array[] = [];
    for (const f of frames) {
      if (this.waitingForKey) {
        if (!f.key) continue;
        this.waitingForKey = false;
      }
      if (f.key && this.pending.length) out.push(this.videoFragment(this.pending));
      if (f.key && this.pending.length) this.pending = [];
      this.pending.push(f);
    }
    return out;
  }

  /** The end of the file: what is pending. */
  flush(): Uint8Array[] {
    if (this.track.kind === "audio" || !this.pending.length) return [];
    const out = [this.videoFragment(this.pending)];
    this.pending = [];
    return out;
  }

  private videoFragment(frames: Frame[]): Uint8Array {
    const pts = frames.map((f) => Math.round(this.ticks(f.time)));
    const sorted = [...pts].sort((a, b) => a - b);
    // Decode time i is the i-th presentation time: rising, and never below the GOP's first picture.
    const dts = sorted;
    const fallback = this.frameNs ? Math.round(this.ticks(this.frameNs)) : this.lastDuration || 3000;
    const samples: Sample[] = frames.map((f, i) => {
      const duration = i + 1 < dts.length ? Math.max(1, dts[i + 1]! - dts[i]!) : fallback;
      return { data: f.data, duration, cts: pts[i]! - dts[i]!, key: f.key };
    });
    if (samples.length > 1) this.lastDuration = samples[samples.length - 2]!.duration;
    return mediaSegment(this.sequence++, dts[0]!, samples);
  }

  private audioFragment(frames: Frame[]): Uint8Array {
    const fixed = this.track.frameSamples;
    const samples: Sample[] = frames.map((f) => ({
      data: f.data,
      duration: fixed || opusSamples(f.data),
      cts: 0,
      key: true,
    }));
    return mediaSegment(this.sequence++, this.ticks(frames[0]!.time), samples);
  }
}
