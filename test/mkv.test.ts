// Matroska → fragmented MP4 (C-15.4) and embedded text subtitles (C-17.4): files written by the test's own Matroska
// writer (scripts/mkv-writer.mjs), read back by core/mkv.ts, rewrapped by core/fmp4.ts, and the plan of core/remux.ts.
import { describe, expect, it } from "vitest";
import { writeMkv } from "../scripts/mkv-writer.mjs";
import { av1Codec, Fragmenter, hevcCodec, initSegment, mediaSegment, mp4TrackFor, opusSamples, readAsc } from "../src/core/fmp4";
import { type ReadAt, remuxProblem } from "../src/core/formats";
import { cueBefore, type MkvHeader, readCluster, readMkvHeader, readTextTrack, trackLabel } from "../src/core/mkv";
import { planRemux, type RemuxBrowser } from "../src/core/remux";

const reader =
  (b: Uint8Array): ReadAt =>
  async (offset, length) =>
    b.slice(offset, Math.min(b.length, offset + length));

const AVCC = Uint8Array.of(1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x1f, 0x01, 0x00, 0x02, 0x68, 0xee);
const ASC = Uint8Array.of(0x11, 0x90); // AAC LC, 48 kHz, stereo
const OPUS_HEAD = Uint8Array.of(...new TextEncoder().encode("OpusHead"), 1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0);
const frame = (n: number, fill: number) => new Uint8Array(n).fill(fill);
const text = (s: string) => new TextEncoder().encode(s);

/** A film: H.264 with B-frames (25 fps), AAC in laces, SRT and ASS subtitles, Cues at the end. */
function film(extra: Partial<Parameters<typeof writeMkv>[0]> = {}) {
  return writeMkv({
    duration: 2000,
    cues: true,
    tracks: [
      { number: 1, type: 1, codec: "V_MPEG4/ISO/AVC", private: AVCC, width: 640, height: 360, defaultDuration: 40_000_000 },
      { number: 2, type: 2, codec: "A_AAC", private: ASC, rate: 48000, channels: 2, language: "jpn", name: "Main" },
      { number: 3, type: 17, codec: "S_TEXT/UTF8", language: "eng" },
      { number: 4, type: 17, codec: "S_TEXT/ASS", language: "fre", name: "Signs", forced: true, isDefault: false },
    ],
    clusters: [
      {
        time: 0,
        blocks: [
          { track: 1, rel: 0, key: true, data: frame(50, 1) }, // I   pts 0
          { track: 1, rel: 120, data: frame(20, 2) }, // P   pts 120
          { track: 1, rel: 40, data: frame(10, 3) }, // B   pts 40
          { track: 1, rel: 80, data: frame(10, 4) }, // B   pts 80
          { track: 2, rel: 0, key: true, lace: [1, [frame(300, 5), frame(7, 6), frame(256, 7)]] }, // Xiph lace
          { track: 3, rel: 500, group: { duration: 1500 }, data: text("<i>Hello</i>\nthere") },
          { track: 4, rel: 600, group: { duration: 400 }, data: text("1,0,Signs,,0,0,0,,{\\an8}EXIT\\Nnow, please") },
        ],
      },
      {
        time: 1000,
        blocks: [
          { track: 1, rel: 0, key: true, data: frame(40, 8) }, // I pts 1000
          { track: 1, rel: 80, group: { reference: true }, data: frame(12, 9) }, // P (BlockGroup with a reference)
          { track: 1, rel: 40, data: frame(9, 10) }, // B
          { track: 2, rel: 0, key: true, lace: [3, [frame(100, 11), frame(90, 12), frame(130, 13), frame(5, 14)]] }, // EBML lace
          { track: 2, rel: 85, key: true, lace: [2, [frame(16, 15), frame(16, 16)]] }, // fixed lace
          { track: 3, rel: 200, group: { duration: 300 }, data: text("Second &amp; last") },
        ],
      },
    ],
    ...extra,
  });
}

describe("reading a Matroska file (C-15.4)", () => {
  it("reads Info, Tracks and the Cues after the clusters (by the SeekHead)", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    expect(h.docType).toBe("matroska");
    expect(h.timecodeScale).toBe(1_000_000);
    expect(h.duration).toBe(2);
    expect(h.tracks.map((t) => [t.number, t.kind, t.codecId])).toEqual([
      [1, "video", "V_MPEG4/ISO/AVC"],
      [2, "audio", "A_AAC"],
      [3, "subtitle", "S_TEXT/UTF8"],
      [4, "subtitle", "S_TEXT/ASS"],
    ]);
    expect(h.tracks[0]).toMatchObject({ width: 640, height: 360, defaultDuration: 40_000_000, codecPrivate: AVCC });
    expect(h.tracks[1]).toMatchObject({ sampleRate: 48000, channels: 2, language: "jpn", name: "Main", isDefault: true });
    expect(h.tracks[3]).toMatchObject({ forced: true, isDefault: false });
    expect(h.cues.map((c) => c.time)).toEqual([0, 1]);
    // Each cue points at a cluster.
    for (const c of h.cues) expect(Array.from(file.subarray(c.cluster, c.cluster + 4))).toEqual([0x1f, 0x43, 0xb6, 0x75]);
    expect(h.firstCluster).toBe(h.cues[0]!.cluster);
    expect(cueBefore(h, 0.5)).toBe(h.cues[0]!.cluster);
    expect(cueBefore(h, 1.2)).toBe(h.cues[1]!.cluster);
    expect(cueBefore({ ...h, cues: [] }, 1.2)).toBe(h.firstCluster);
  });

  it("reads clusters into frames: times, keyframes, BlockGroups and every kind of lace", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    const c1 = (await readCluster(reader(file), h, h.firstCluster!, new Set([1, 2])))!;
    expect(c1.time).toBe(0);
    const video = c1.frames.filter((f) => f.track === 1);
    expect(video.map((f) => [f.time / 1e6, f.key, f.data.length])).toEqual([
      [0, true, 50],
      [120, false, 20],
      [40, false, 10],
      [80, false, 10],
    ]);
    const audio = c1.frames.filter((f) => f.track === 2);
    expect(audio.map((f) => [f.data.length, f.data[0]])).toEqual([
      [300, 5],
      [7, 6],
      [256, 7],
    ]);
    expect(c1.frames.some((f) => f.track === 3)).toBe(false); // not asked for
    const c2 = (await readCluster(reader(file), h, c1.next, new Set([1, 2])))!;
    expect(c2.time).toBe(1);
    expect(c2.frames.filter((f) => f.track === 1).map((f) => [f.time / 1e6, f.key])).toEqual([
      [1000, true],
      [1080, false], // a BlockGroup with a ReferenceBlock is no keyframe
      [1040, false],
    ]);
    expect(
      c2.frames
        .filter((f) => f.track === 2)
        .map((f) => [f.data.length, f.data[0]])
        .slice(0, 6),
    ).toEqual([
      [100, 11],
      [90, 12],
      [130, 13],
      [5, 14],
      [16, 15],
      [16, 16],
    ]);
    // After the last cluster: the Cues, then the end.
    expect(await readCluster(reader(file), h, c2.next, new Set([1]))).toBeNull();
  });

  it("reads a cluster of unknown size up to the next one, and puts stripped headers back", async () => {
    const file = writeMkv({
      tracks: [{ number: 1, type: 2, codec: "A_MPEG/L3", rate: 44100, strip: Uint8Array.of(0xff, 0xfb) }],
      clusters: [
        { time: 0, unknownSize: true, blocks: [{ track: 1, rel: 0, key: true, data: frame(4, 1) }] },
        { time: 26, blocks: [{ track: 1, rel: 0, key: true, data: frame(4, 2) }] },
      ],
    });
    const h = await readMkvHeader(reader(file), file.length);
    const c1 = (await readCluster(reader(file), h, h.firstCluster!, new Set([1])))!;
    expect(c1.frames.map((f) => Array.from(f.data))).toEqual([[0xff, 0xfb, 1, 1, 1, 1]]);
    const c2 = (await readCluster(reader(file), h, c1.next, new Set([1])))!;
    expect(c2.time).toBe(0.026);
    expect(Array.from(c2.frames[0]!.data)).toEqual([0xff, 0xfb, 2, 2, 2, 2]);
  });

  it("refuses what isn't Matroska", async () => {
    await expect(readMkvHeader(reader(text("RIFF....AVI ")), 12)).rejects.toThrow();
  });
});

describe("embedded text subtitles (C-17.4)", () => {
  it("reads an SRT-style and an ASS track whole, with their durations", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    const progress: number[] = [];
    expect(await readTextTrack(reader(file), h, 3, (p) => progress.push(p))).toEqual([
      { start: 0.5, end: 2, text: "Hello\nthere" },
      { start: 1.2, end: 1.5, text: "Second & last" },
    ]);
    expect(progress.at(-1)).toBe(1);
    expect(await readTextTrack(reader(file), h, 4)).toEqual([{ start: 0.6, end: 1, text: "EXIT\nnow, please" }]);
    await expect(readTextTrack(reader(file), h, 1)).rejects.toThrow(/not a text subtitle/);
  });

  it("reads zlib-compressed subtitle frames", async () => {
    const deflate = async (b: Uint8Array) =>
      new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    const file = writeMkv({
      tracks: [{ number: 1, type: 17, codec: "S_TEXT/UTF8", zlib: true }],
      clusters: [{ time: 0, blocks: [{ track: 1, rel: 100, group: { duration: 900 }, data: await deflate(text("Packed")) }] }],
    });
    const h = await readMkvHeader(reader(file), file.length);
    expect(await readTextTrack(reader(file), h, 1)).toEqual([{ start: 0.1, end: 1, text: "Packed" }]);
  });

  it("labels tracks by name, language and forced", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    expect(trackLabel(h.tracks[2]!)).toBe("English");
    expect(trackLabel(h.tracks[3]!)).toBe("Signs · French · forced");
    expect(trackLabel({ ...h.tracks[2]!, language: "und" })).toBe("Track 3");
  });
});

// ---- MP4 boxes, read back -----------------------------------------------------------------------------------------

interface Box {
  type: string;
  start: number;
  end: number;
  body: number;
}

const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
function boxesIn(b: Uint8Array, start = 0, end = b.length): Box[] {
  const out: Box[] = [];
  for (let at = start; at + 8 <= end; ) {
    const size = u32(b, at);
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), start: at, end: at + size, body: at + 8 });
    if (size < 8) break;
    at += size;
  }
  return out;
}
/** The box at a path ("moov/trak/mdia"), with the bytes to skip inside sample entries and full boxes. */
function find(b: Uint8Array, path: string): Box {
  const skip: Record<string, number> = { stsd: 8, avc1: 78, hvc1: 78, av01: 78, mp4a: 28, Opus: 28 };
  let list = boxesIn(b);
  let found: Box | undefined;
  for (const name of path.split("/")) {
    found = list.find((x) => x.type === name);
    if (!found) throw new Error(`no ${name} in ${path}`);
    list = boxesIn(b, found.body + (skip[name] ?? 0), found.end);
  }
  return found!;
}

describe("fragmented MP4 (C-15.4)", () => {
  it("rewraps H.264: the codec string from avcC, and avcC as it was in the moov", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    const v = mp4TrackFor(h.tracks[0]!)!;
    expect(v.mime).toBe('video/mp4; codecs="avc1.64001f"');
    const init = initSegment(v);
    expect(boxesIn(init).map((x) => x.type)).toEqual(["ftyp", "moov"]);
    const avcC = find(init, "moov/trak/mdia/minf/stbl/stsd/avc1/avcC");
    expect(init.subarray(avcC.body, avcC.end)).toEqual(AVCC);
    const tkhd = find(init, "moov/trak/tkhd");
    expect(u32(init, tkhd.end - 8) / 65536).toBe(640);
    expect(u32(init, find(init, "moov/trak/mdia/mdhd").body + 12)).toBe(90000); // timescale
    expect(find(init, "moov/mvex/trex")).toBeTruthy();
  });

  it("rewraps AAC (esds with the AudioSpecificConfig), Opus (dOps, big-endian) and MP3 (object type 0x6B)", () => {
    const base = { number: 2, kind: "audio" as const, defaultDuration: null, name: "", language: "", isDefault: true, forced: false };
    const t = {
      ...base,
      enabled: true,
      width: 0,
      height: 0,
      displayWidth: 0,
      displayHeight: 0,
      sampleRate: 48000,
      outputSampleRate: 0,
      channels: 2,
      bitDepth: 0,
      stripped: null,
      zlib: false,
      unreadable: false,
    };
    const aac = mp4TrackFor({ ...t, codecId: "A_AAC", codecPrivate: ASC })!;
    expect(aac).toMatchObject({ mime: 'audio/mp4; codecs="mp4a.40.2"', timescale: 48000, frameSamples: 1024 });
    const esds = find(initSegment(aac), "moov/trak/mdia/minf/stbl/stsd/mp4a/esds");
    const esdsBytes = initSegment(aac).subarray(esds.body, esds.end);
    expect(Array.from(esdsBytes.slice(-8, -6))).toEqual(Array.from(ASC)); // the DSI, before the 6-byte SL descriptor
    // An old-style AAC track without CodecPrivate: the config is built from the codec id and the rate.
    const old = mp4TrackFor({ ...t, codecId: "A_AAC/MPEG4/LC", codecPrivate: null })!;
    expect(old.mime).toBe('audio/mp4; codecs="mp4a.40.2"');
    expect(readAsc(Uint8Array.of(0x11, 0x90))).toEqual({ objectType: 2, rate: 48000 });

    const opus = mp4TrackFor({ ...t, codecId: "A_OPUS", codecPrivate: OPUS_HEAD })!;
    expect(opus).toMatchObject({ mime: 'audio/mp4; codecs="opus"', timescale: 48000, frameSamples: 0 });
    const init = initSegment(opus);
    const dops = find(init, "moov/trak/mdia/minf/stbl/stsd/Opus/dOps");
    expect(Array.from(init.subarray(dops.body, dops.end))).toEqual([0, 2, 0x01, 0x38, 0, 0, 0xbb, 0x80, 0, 0, 0]);

    const mp3 = mp4TrackFor({ ...t, codecId: "A_MPEG/L3", codecPrivate: null, sampleRate: 44100 })!;
    expect(mp3).toMatchObject({ timescale: 44100, frameSamples: 1152 });
    const m = initSegment(mp3);
    const e = find(m, "moov/trak/mdia/minf/stbl/stsd/mp4a/esds");
    expect(Array.from(m.subarray(e.body, e.end))).toContain(0x6b);

    expect(mp4TrackFor({ ...t, codecId: "A_DTS", codecPrivate: null })).toBeNull();
    expect(mp4TrackFor({ ...t, codecId: "A_AAC", codecPrivate: ASC, unreadable: true })).toBeNull();
  });

  it("names HEVC and AV1 as browsers expect", () => {
    // Main profile, level 4.0 (120), progressive source flag: hvc1.1.6.L120.90
    const hvcC = Uint8Array.of(1, 0x01, 0x60, 0, 0, 0, 0x90, 0, 0, 0, 0, 0, 120, ...new Array(10).fill(0));
    expect(hevcCodec(hvcC)).toBe("hvc1.1.6.L120.90");
    // Main 10, high tier, level 5.1 (153)
    const main10 = Uint8Array.of(1, 0x22, 0x20, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 153, ...new Array(10).fill(0));
    expect(hevcCodec(main10)).toBe("hvc1.2.4.H153.B0");
    // AV1 main profile, level 4.0 (8), main tier, 8-bit; and 10-bit
    expect(av1Codec(Uint8Array.of(0x81, 0x08, 0x0c, 0))).toBe("av01.0.08M.08");
    expect(av1Codec(Uint8Array.of(0x81, 0x0d, 0x4c, 0))).toBe("av01.0.13M.10");
  });

  it("writes a moof whose data offset points at the samples in the mdat", () => {
    const samples = [
      { data: frame(5, 1), duration: 3600, cts: 0, key: true },
      { data: frame(3, 2), duration: 3600, cts: -3600, key: false },
    ];
    const seg = mediaSegment(7, 90000, samples);
    const [moof, mdat] = boxesIn(seg);
    expect([moof!.type, mdat!.type]).toEqual(["moof", "mdat"]);
    const trun = find(seg, "moof/traf/trun");
    expect(seg[trun.body]).toBe(1); // version 1: signed composition offsets
    expect(u32(seg, trun.body + 4)).toBe(2); // samples
    const offset = u32(seg, trun.body + 8);
    expect(offset).toBe(mdat!.body - moof!.start);
    expect(Array.from(seg.subarray(moof!.start + offset, moof!.start + offset + 8))).toEqual([1, 1, 1, 1, 1, 2, 2, 2]);
    const tfdt = find(seg, "moof/traf/tfdt");
    expect(u32(seg, tfdt.body + 8)).toBe(90000);
    expect(new DataView(seg.buffer).getInt32(trun.body + 12 + 16 + 12)).toBe(-3600); // second sample's cts
    expect(u32(seg, find(seg, "moof/mfhd").body + 4)).toBe(7);
  });

  it("cuts video at keyframes; decode times rise and presentation times come back exactly", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    const v = mp4TrackFor(h.tracks[0]!)!;
    const frag = new Fragmenter(v, h.tracks[0]!.defaultDuration);
    const c1 = (await readCluster(reader(file), h, h.firstCluster!, new Set([1])))!;
    const c2 = (await readCluster(reader(file), h, c1.next, new Set([1])))!;
    expect(frag.push(c1.frames)).toEqual([]); // the GOP isn't complete until the next keyframe
    const [first] = frag.push(c2.frames);
    const [second] = frag.flush();
    const read = (seg: Uint8Array) => {
      const tfdt = find(seg, "moof/traf/tfdt");
      let dts = u32(seg, tfdt.body + 8);
      const trun = find(seg, "moof/traf/trun");
      const n = u32(seg, trun.body + 4);
      const out: { dts: number; pts: number; key: boolean }[] = [];
      for (let i = 0; i < n; i++) {
        const at = trun.body + 12 + i * 16;
        const cts = new DataView(seg.buffer).getInt32(at + 12);
        out.push({ dts, pts: dts + cts, key: u32(seg, at + 8) === 0x02000000 });
        dts += u32(seg, at);
      }
      return out;
    };
    const a = read(first!);
    const b = read(second!);
    expect(a.map((s) => s.pts)).toEqual([0, 10800, 3600, 7200]); // 0, 120, 40, 80 ms at 90 kHz, in decode order
    expect(b.map((s) => s.pts)).toEqual([90000, 97200, 93600]);
    const dts = [...a, ...b].map((s) => s.dts);
    expect(dts).toEqual([...dts].sort((x, y) => x - y)); // rising
    expect(new Set(dts).size).toBe(dts.length);
    expect(a.map((s) => s.key)).toEqual([true, false, false, false]);
    // After a seek it waits for a keyframe: a P-frame first is dropped.
    frag.reset();
    expect(frag.push([{ ...c2.frames[1]! }])).toEqual([]);
    expect(frag.flush()).toEqual([]);
  });

  it("gives audio fragments their time and each frame's length", async () => {
    const file = film();
    const h = await readMkvHeader(reader(file), file.length);
    const a = mp4TrackFor(h.tracks[1]!)!;
    const c2 = (await readCluster(
      reader(file),
      h,
      (await readCluster(reader(file), h, h.firstCluster!, new Set([2])))!.next,
      new Set([2]),
    ))!;
    const [seg] = new Fragmenter(a, null).push(c2.frames);
    expect(u32(seg!, find(seg!, "moof/traf/tfdt").body + 8)).toBe(48000); // 1 s at 48 kHz
    const trun = find(seg!, "moof/traf/trun");
    expect(u32(seg!, trun.body + 4)).toBe(6);
    expect(u32(seg!, trun.body + 12)).toBe(1024);
    // Opus: the length from each packet's TOC byte.
    expect(opusSamples(Uint8Array.of(0xfc))).toBe(960); // CELT FB 20 ms, one frame
    expect(opusSamples(Uint8Array.of(0xfd))).toBe(1920); // two frames
    expect(opusSamples(Uint8Array.of(0x1b, 0x03))).toBe(2880 * 3); // SILK NB 60 ms, three frames (code 3)
    expect(opusSamples(Uint8Array.of(0xe0))).toBe(120); // CELT FB 2.5 ms
  });
});

describe("when to rewrap (C-15.4)", () => {
  const header = async (extra: Parameters<typeof film>[0] = {}): Promise<MkvHeader> => {
    const file = film(extra);
    return readMkvHeader(reader(file), file.length);
  };
  const firefox: RemuxBrowser = {
    supports: (t) => /avc1|mp4a\.40|opus/.test(t) && t.includes("mp4"),
    chromium: false,
    mse: true,
  };
  const chrome: RemuxBrowser = { ...firefox, chromium: true };

  it("a browser that can't open MKV: rewrap with the default audio track", async () => {
    const plan = planRemux(await header(), firefox)!;
    expect(plan.why).toBe("container");
    expect(plan.video?.track.number).toBe(1);
    expect(plan.audio?.track.number).toBe(2);
    expect(remuxProblem(plan)).toBeNull();
    expect(planRemux(await header(), { ...firefox, mse: false })).toBeNull(); // no MSE: nothing to do
    expect(planRemux(await header(), { ...firefox, supports: (t) => /mp4a/.test(t) })).toBeNull(); // the picture can't play
  });

  it("Chromium opens MKV itself, unless its first audio track can't play and another can, or it is asked to", async () => {
    expect(planRemux(await header(), chrome)).toBeNull();
    expect(planRemux(await header(), chrome, { force: true })?.why).toBe("forced");
    const twoAudio = await header({
      tracks: [
        { number: 1, type: 1, codec: "V_MPEG4/ISO/AVC", private: AVCC, width: 640, height: 360 },
        { number: 2, type: 2, codec: "A_DTS", rate: 48000, channels: 6 },
        { number: 3, type: 2, codec: "A_OPUS", private: OPUS_HEAD, isDefault: false },
      ],
    });
    const plan = planRemux(twoAudio, chrome)!;
    expect(plan.why).toBe("audio");
    expect(plan.audio?.track.codecId).toBe("A_OPUS");
    expect(plan.unplayableAudio.map((t) => t.codecId)).toEqual(["A_DTS"]);
    // The viewer's pick wins.
    expect(planRemux(twoAudio, firefox, { audioTrack: 3 })?.audio?.track.number).toBe(3);
  });

  it("with no audio it can play, the picture is rewrapped and the warning names the codec", async () => {
    const dtsOnly = await header({
      tracks: [
        { number: 1, type: 1, codec: "V_MPEG4/ISO/AVC", private: AVCC, width: 640, height: 360 },
        { number: 2, type: 2, codec: "A_DTS", rate: 48000, channels: 6 },
      ],
    });
    const plan = planRemux(dtsOnly, firefox)!;
    expect(plan.audio).toBeNull();
    expect(remuxProblem(plan)).toMatch(/audio is DTS, which this browser can't decode, so it plays without sound/);
    // MP3 goes by another name in some browsers.
    const mp3 = await header({ tracks: [{ number: 1, type: 2, codec: "A_MPEG/L3", rate: 44100 }] });
    const p = planRemux(mp3, { ...firefox, supports: (t) => t === 'audio/mp4; codecs="mp4a.6B"' })!;
    expect(p.audio?.mp4.mime).toBe('audio/mp4; codecs="mp4a.6B"');
  });
});
