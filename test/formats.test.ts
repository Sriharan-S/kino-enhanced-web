// Reading a file's container and codecs, and naming what this browser can't play (C-15.2, C-15.3).
import { describe, expect, it } from "vitest";
import { type Browser, type MediaInfo, playProblem, probeMedia, type ReadAt } from "../src/core/formats";

const bytes = (...parts: (number[] | Uint8Array | string)[]) => {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === "string") for (const ch of p) out.push(ch.charCodeAt(0));
    else out.push(...p);
  }
  return new Uint8Array(out);
};
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type: string, ...body: Uint8Array[]) => {
  const len = 8 + body.reduce((n, b) => n + b.length, 0);
  return bytes(be32(len), type, ...body);
};
const fullBox = (type: string, payload: Uint8Array) => box(type, bytes([0, 0, 0, 0]), payload);
const zeros = (n: number) => new Uint8Array(n);

/** A sample entry: 8-byte header, then (for audio) 28 bytes of fields, then child boxes. */
const entry = (fourcc: string, ...children: Uint8Array[]) => box(fourcc, zeros(28), ...children);
const trak = (handler: "vide" | "soun", sampleEntry: Uint8Array) =>
  box(
    "trak",
    box(
      "mdia",
      fullBox("hdlr", bytes(zeros(4), handler, zeros(12))),
      box("minf", box("stbl", fullBox("stsd", bytes(be32(1), sampleEntry)))),
    ),
  );
/** An esds whose decoder config names an object type (0x40 AAC, 0x6B MP3, 0xA5 AC-3). */
const esds = (objectType: number) => fullBox("esds", bytes([0x03, 0x19, 0, 1, 0], [0x04, 0x11, objectType], zeros(16)));

const reader =
  (b: Uint8Array): ReadAt =>
  async (offset, length) =>
    b.slice(offset, offset + length);
const probe = (b: Uint8Array) => probeMedia(reader(b), b.length);

// EBML
const ebml = (id: number[], body: Uint8Array) => {
  const n = body.length;
  return bytes(id, n < 127 ? [0x80 | n] : [0x40 | (n >> 8), n & 255], body);
};
const unknownSize = (id: number[], body: Uint8Array) => bytes(id, [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], body);
const track = (type: number, codec: string) => ebml([0xae], bytes(ebml([0x83], bytes([type])), ebml([0x86], bytes(codec))));
const mkv = (docType: string, ...tracks: Uint8Array[]) =>
  bytes(
    ebml([0x1a, 0x45, 0xdf, 0xa3], ebml([0x42, 0x82], bytes(docType))),
    unknownSize(
      [0x18, 0x53, 0x80, 0x67],
      bytes(
        ebml([0x15, 0x49, 0xa9, 0x66], bytes(zeros(4))), // Info
        ebml([0x16, 0x54, 0xae, 0x6b], bytes(...tracks)), // Tracks
        ebml([0x1f, 0x43, 0xb6, 0x75], bytes(zeros(8))), // Cluster
      ),
    ),
  );

const browser = (supported: string[], chromium = true): Browser => ({
  supports: (t) => supported.some((s) => t.includes(s)),
  chromium,
  mse: false,
});
const chrome = browser(["avc1", "vp09", "vp9", "vp8", "av01", "mp4a", "opus", "flac", "audio/mpeg"]);

describe("reading a file's tracks", () => {
  it("reads MP4 tracks, with moov after mdat, and the real codec of an mp4a entry", async () => {
    const file = bytes(
      box("ftyp", bytes("isom", zeros(4))),
      box("mdat", zeros(64)),
      box("moov", trak("vide", box("hvc1", zeros(70))), trak("soun", entry("mp4a", esds(0xa5))), trak("soun", entry("mp4a", esds(0x40)))),
    );
    const info = await probe(file);
    expect(info.container).toBe("mp4");
    expect(info.video.map((c) => c.name)).toEqual(["HEVC (H.265)"]);
    expect(info.audio.map((c) => c.name)).toEqual(["AC-3 (Dolby Digital)", "AAC"]);
  });

  it("reads a moov with a 64-bit size", async () => {
    const inner = trak("vide", box("av01", zeros(70)));
    const moov64 = bytes(be32(1), "moov", be32(0), be32(16 + inner.length), inner);
    const info = await probe(bytes(box("ftyp", bytes("isom", zeros(4))), moov64));
    expect(info.video.map((c) => c.name)).toEqual(["AV1"]);
  });

  it("gives up on a file of endless tiny boxes", async () => {
    const n = 20_000;
    const file = new Uint8Array(16 + 8 * n);
    file.set(box("ftyp", bytes("isom", zeros(4))), 0);
    for (let i = 0; i < n; i++) file.set([0, 0, 0, 8, 102, 114, 101, 101], 16 + i * 8); // "free" boxes
    let reads = 0;
    const counting: ReadAt = async (offset, length) => (reads++, file.slice(offset, offset + length));
    const info = await probeMedia(counting, file.length);
    expect(info).toEqual({ container: "mp4", video: [], audio: [] });
    expect(reads).toBeLessThanOrEqual(10_001 + 1); // the head, then at most 10 000 boxes
  });

  it("tells MOV from MP4", async () => {
    const info = await probe(bytes(box("ftyp", bytes("qt  ", zeros(4))), box("moov", trak("vide", box("avc1", zeros(70))))));
    expect(info.container).toBe("mov");
    expect(info.video[0]?.name).toBe("H.264");
  });

  it("reads Matroska and WebM tracks", async () => {
    const info = await probe(mkv("matroska", track(1, "V_MPEG4/ISO/AVC"), track(2, "A_DTS"), track(17, "S_TEXT/UTF8")));
    expect(info).toEqual({
      container: "mkv",
      video: [{ id: "V_MPEG4/ISO/AVC", name: "H.264", mime: 'video/mp4; codecs="avc1.640028"' }],
      audio: [{ id: "A_DTS", name: "DTS", mime: 'audio/mp4; codecs="dtsc"' }],
    });
    expect((await probe(mkv("webm", track(1, "V_VP9")))).container).toBe("webm");
  });

  it("recognises containers browsers don't open", async () => {
    expect((await probe(bytes("RIFF", zeros(4), "AVI ", zeros(20)))).container).toBe("avi");
    const ts = zeros(400);
    ts[0] = ts[188] = 0x47;
    expect((await probe(ts)).container).toBe("ts");
    expect((await probe(bytes("Good morning, this is a text file that is long enough to read.")))?.container).toBe("unknown");
  });
});

describe("what this browser can't play", () => {
  const info = (v: Partial<MediaInfo>): MediaInfo => ({ container: "mp4", video: [], audio: [], ...v });
  const c = (name: string, mime: string | null | undefined) => ({ id: name, name, mime });

  it("names the codec and says what to do", () => {
    expect(playProblem(info({ video: [c("HEVC (H.265)", 'video/mp4; codecs="hvc1"')] }), chrome)).toMatch(
      /video is HEVC \(H\.265\).*H\.264 copy, or Kino for Windows/,
    );
    expect(playProblem(info({ video: [c("H.264", "avc1")], audio: [c("DTS", 'audio/mp4; codecs="dtsc"')] }), chrome)).toMatch(
      /audio is DTS, which this browser can't decode, so it may play without sound/,
    );
    expect(playProblem(info({ container: "avi" }), chrome)).toMatch(/Browsers can't open AVI files/);
  });

  it("says when another audio track would have played", () => {
    const p = playProblem(info({ audio: [c("AC-3 (Dolby Digital)", "ac-3"), c("AAC", "mp4a")] }), chrome);
    expect(p).toMatch(/plays only the first audio track/);
  });

  it("lets Chromium open MKV, and not others unless they say so", () => {
    const mkvInfo = info({ container: "mkv", video: [c("H.264", "avc1")] });
    expect(playProblem(mkvInfo, chrome)).toBeNull();
    expect(playProblem(mkvInfo, browser(["avc1"], false))).toMatch(/can't open MKV files\. Chrome and Edge can/);
    expect(playProblem(mkvInfo, browser(["avc1", "video/x-matroska"], false))).toBeNull();
  });

  it("gives an unknown codec, or an unreadable file, the benefit of the doubt", () => {
    expect(playProblem(info({ video: [c("xyz1", undefined)] }), chrome)).toBeNull();
    expect(playProblem(info({ container: "unknown" }), chrome)).toBeNull();
    expect(playProblem(info({ video: [c("MPEG-2", null)] }), chrome)).toMatch(/video is MPEG-2/);
  });
});
