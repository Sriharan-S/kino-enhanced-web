// What a file holds, and whether this browser can play it (spec §15, roadmap C-15.2, C-15.3). A small reader for the
// container header: MP4/MOV (the sample entries in `moov`) and Matroska/WebM (the CodecIDs in `Tracks`); AVI, MPEG-TS,
// WMV and FLV are recognised by their first bytes. It reads slices of the File, never the whole of it.
import { type Chapter, parseChpl } from "./chapters";
import { type MkvHeader, readMkvHeader } from "./mkv";
import { planRemux, type RemuxPlan } from "./remux";

export type Container = "mp4" | "mov" | "webm" | "mkv" | "avi" | "ts" | "wmv" | "flv" | "unknown";

export interface Codec {
  /** The id in the file: an MP4 sample entry ("avc1") or a Matroska CodecID ("A_AC3"). */
  id: string;
  /** What people call it, for messages: "AC-3 (Dolby Digital)". */
  name: string;
  /** A MIME type that asks the browser about this codec alone; null when no browser plays it; undefined when unknown. */
  mime: string | null | undefined;
}

export interface MediaInfo {
  container: Container;
  video: Codec[];
  audio: Codec[];
  /** MP4 chapters (Nero chpl), when the file has them (C-12.12). */
  chapters?: Chapter[];
}

/** Reads `length` bytes at `offset` (fewer at the end). */
export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

export const readerFor =
  (blob: Blob): ReadAt =>
  async (offset, length) =>
    new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + length)).arrayBuffer());

/** The most of a file read to find its tracks: `moov` can be large in long films, but not this large. */
const MAX_HEADER = 16 * 1024 * 1024;
/** Top-level MP4 boxes looked at before giving up on finding `moov` (real files have a handful). */
const MAX_TOP_BOXES = 10_000;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

/** What the file holds, from its first bytes and its track list; `unknown` with no codecs when it can't tell. */
export async function probeMedia(read: ReadAt, size: number): Promise<MediaInfo> {
  const head = await read(0, 4096);
  const none = (container: Container): MediaInfo => ({ container, video: [], audio: [] });
  if (head.length < 12) return none("unknown");
  if (ascii(head, 4, 4) === "ftyp" || ["moov", "mdat", "free", "wide", "skip"].includes(ascii(head, 4, 4)))
    return probeMp4(read, size, head);
  if (u32(head, 0) === 0x1a45dfa3) return probeMatroska(read, size);
  if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "AVI ") return none("avi");
  if (head[0] === 0x47 && head.length > 188 && head[188] === 0x47) return none("ts");
  if (u32(head, 0) === 0x3026b275 && u32(head, 4) === 0x8e66cf11) return none("wmv");
  if (ascii(head, 0, 3) === "FLV") return none("flv");
  return none("unknown");
}

// ---- MP4 and QuickTime -------------------------------------------------------------------------------------------

const MP4_VIDEO: Record<string, [string, string | null]> = {
  avc1: ["H.264", 'video/mp4; codecs="avc1.640028"'],
  avc3: ["H.264", 'video/mp4; codecs="avc3.640028"'],
  hvc1: ["HEVC (H.265)", 'video/mp4; codecs="hvc1.1.6.L120.90"'],
  hev1: ["HEVC (H.265)", 'video/mp4; codecs="hev1.1.6.L120.90"'],
  vp09: ["VP9", 'video/mp4; codecs="vp09.00.40.08"'],
  av01: ["AV1", 'video/mp4; codecs="av01.0.08M.08"'],
  mp4v: ["MPEG-4 Part 2", null],
  apcn: ["Apple ProRes", null],
  apch: ["Apple ProRes", null],
  apcs: ["Apple ProRes", null],
  apco: ["Apple ProRes", null],
  ap4h: ["Apple ProRes", null],
  mjpa: ["Motion JPEG", null],
  jpeg: ["Motion JPEG", null],
};

const MP4_AUDIO: Record<string, [string, string | null]> = {
  mp4a: ["AAC", 'audio/mp4; codecs="mp4a.40.2"'],
  "ac-3": ["AC-3 (Dolby Digital)", 'audio/mp4; codecs="ac-3"'],
  "ec-3": ["E-AC-3 (Dolby Digital Plus)", 'audio/mp4; codecs="ec-3"'],
  dtsc: ["DTS", 'audio/mp4; codecs="dtsc"'],
  dtsh: ["DTS-HD", 'audio/mp4; codecs="dtsh"'],
  dtsl: ["DTS-HD Master Audio", 'audio/mp4; codecs="dtsl"'],
  dtse: ["DTS Express", 'audio/mp4; codecs="dtse"'],
  Opus: ["Opus", 'audio/mp4; codecs="opus"'],
  fLaC: ["FLAC", 'audio/mp4; codecs="flac"'],
  ".mp3": ["MP3", "audio/mpeg"],
  alac: ["Apple Lossless", null],
  mlpa: ["Dolby TrueHD", null],
};

/** An `mp4a` entry's real codec, from the object type in its `esds` (AAC, MP3, or Dolby/DTS carried that way). */
const ESDS_OBJECT: Record<number, string> = { 0x6b: ".mp3", 0x69: ".mp3", 0xa5: "ac-3", 0xa6: "ec-3", 0xa9: "dtsc" };

async function probeMp4(read: ReadAt, size: number, head: Uint8Array): Promise<MediaInfo> {
  const container: Container = ascii(head, 4, 4) === "ftyp" && ascii(head, 8, 4) === "qt  " ? "mov" : "mp4";
  // Walk the top-level boxes to `moov`; it may come after `mdat`, at the end of the file.
  let at = 0;
  for (let n = 0; n < MAX_TOP_BOXES && at + 8 <= size; n++) {
    const h = await read(at, 16);
    if (h.length < 8) break;
    let len = u32(h, 0);
    let headLen = 8;
    const type = ascii(h, 4, 4);
    if (len === 1 && h.length >= 16) {
      len = u32(h, 8) * 2 ** 32 + u32(h, 12);
      headLen = 16;
    } else if (len === 0) len = size - at;
    if (len < headLen) break;
    if (type === "moov") {
      if (len > MAX_HEADER) break;
      const moov = await read(at, len);
      return { container, ...mp4Tracks(moov, headLen), chapters: mp4Chapters(moov, headLen) };
    }
    at += len;
  }
  return { container, video: [], audio: [] };
}

/** The boxes inside `b` from `start` to `end`: [type, payload start, end]. */
function* boxes(b: Uint8Array, start: number, end: number): Generator<[string, number, number]> {
  let at = start;
  while (at + 8 <= end) {
    let len = u32(b, at);
    let headLen = 8;
    if (len === 1) {
      len = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12);
      headLen = 16;
    } else if (len === 0) len = end - at;
    if (len < headLen || at + len > end) return;
    yield [ascii(b, at + 4, 4), at + headLen, at + len];
    at += len;
  }
}

const child = (b: Uint8Array, start: number, end: number, type: string) => {
  for (const x of boxes(b, start, end)) if (x[0] === type) return x;
  return null;
};

function mp4Tracks(moov: Uint8Array, headLen = 8): { video: Codec[]; audio: Codec[] } {
  const video: Codec[] = [];
  const audio: Codec[] = [];
  for (const [type, s, e] of boxes(moov, headLen, moov.length)) {
    if (type !== "trak") continue;
    const mdia = child(moov, s, e, "mdia");
    if (!mdia) continue;
    const hdlr = child(moov, mdia[1], mdia[2], "hdlr");
    const handler = hdlr ? ascii(moov, hdlr[1] + 8, 4) : "";
    const minf = child(moov, mdia[1], mdia[2], "minf");
    const stbl = minf && child(moov, minf[1], minf[2], "stbl");
    const stsd = stbl && child(moov, stbl[1], stbl[2], "stsd");
    if (!stsd) continue;
    // stsd: version and flags, entry count, then sample entries (the first one says the codec).
    const entry = stsd[1] + 8;
    if (entry + 8 > stsd[2]) continue;
    let fourcc = ascii(moov, entry + 4, 4);
    if (handler === "soun" && fourcc === "mp4a") fourcc = esdsCodec(moov, entry, Math.min(stsd[2], entry + u32(moov, entry))) ?? fourcc;
    if (handler === "vide") video.push(codecOf(fourcc, MP4_VIDEO));
    else if (handler === "soun") audio.push(codecOf(fourcc, MP4_AUDIO));
  }
  return { video, audio };
}

/** moov/udta/chpl, the Nero chapter list. */
function mp4Chapters(moov: Uint8Array, headLen: number): Chapter[] {
  const udta = child(moov, headLen, moov.length, "udta");
  const chpl = udta && child(moov, udta[1], udta[2], "chpl");
  return chpl ? parseChpl(moov.subarray(chpl[1], chpl[2])) : [];
}

function codecOf(id: string, table: Record<string, [string, string | null]>): Codec {
  const known = table[id];
  return known ? { id, name: known[0], mime: known[1] } : { id, name: id.trim() || "unknown", mime: undefined };
}

/** The codec an `mp4a` entry really holds, from the object type in its `esds` descriptor. */
function esdsCodec(b: Uint8Array, start: number, end: number): string | null {
  for (let i = start + 8; i + 4 <= end; i++) {
    if (ascii(b, i, 4) !== "esds") continue;
    let at = i + 8; // past "esds" and version/flags
    const desc = (): [number, number] | null => {
      if (at >= end) return null;
      const tag = b[at++]!;
      let len = 0;
      for (let k = 0; k < 4 && at < end; k++) {
        const c = b[at++]!;
        len = (len << 7) | (c & 0x7f);
        if (!(c & 0x80)) break;
      }
      return [tag, len];
    };
    const es = desc();
    if (!es || es[0] !== 0x03) return null;
    const flags = b[at + 2] ?? 0;
    at += 3; // ES_ID, flags
    if (flags & 0x80) at += 2; // dependsOn_ES_ID
    if (flags & 0x40) at += 1 + (b[at] ?? 0); // URL
    if (flags & 0x20) at += 2; // OCR_ES_Id
    const dc = desc();
    if (!dc || dc[0] !== 0x04) return null;
    return ESDS_OBJECT[b[at] ?? 0] ?? null;
  }
  return null;
}

// ---- Matroska and WebM -------------------------------------------------------------------------------------------

const MKV_CODECS: [RegExp, string, string | null][] = [
  [/^V_MPEG4\/ISO\/AVC/, "H.264", 'video/mp4; codecs="avc1.640028"'],
  [/^V_MPEGH\/ISO\/HEVC/, "HEVC (H.265)", 'video/mp4; codecs="hvc1.1.6.L120.90"'],
  [/^V_VP8/, "VP8", 'video/webm; codecs="vp8"'],
  [/^V_VP9/, "VP9", 'video/webm; codecs="vp9"'],
  [/^V_AV1/, "AV1", 'video/mp4; codecs="av01.0.08M.08"'],
  [/^V_MPEG2/, "MPEG-2", null],
  [/^V_MPEG4\/ISO\/(ASP|SP|AP)/, "MPEG-4 Part 2 (Xvid, DivX)", null],
  [/^V_MS\/VFW/, "a Video for Windows codec", null],
  [/^V_THEORA/, "Theora", 'video/ogg; codecs="theora"'],
  [/^A_AAC/, "AAC", 'audio/mp4; codecs="mp4a.40.2"'],
  [/^A_AC3/, "AC-3 (Dolby Digital)", 'audio/mp4; codecs="ac-3"'],
  [/^A_EAC3/, "E-AC-3 (Dolby Digital Plus)", 'audio/mp4; codecs="ec-3"'],
  [/^A_DTS\/EXPRESS/, "DTS Express", 'audio/mp4; codecs="dtse"'],
  [/^A_DTS\/LOSSLESS/, "DTS-HD Master Audio", 'audio/mp4; codecs="dtsl"'],
  [/^A_DTS/, "DTS", 'audio/mp4; codecs="dtsc"'],
  [/^A_TRUEHD/, "Dolby TrueHD", null],
  [/^A_OPUS/, "Opus", 'audio/webm; codecs="opus"'],
  [/^A_VORBIS/, "Vorbis", 'audio/webm; codecs="vorbis"'],
  [/^A_FLAC/, "FLAC", 'audio/mp4; codecs="flac"'],
  [/^A_MPEG\/L3/, "MP3", "audio/mpeg"],
  [/^A_MPEG\/L2/, "MPEG audio layer II", null],
];

const EBML_ID = {
  DocType: 0x4282,
  Segment: 0x18538067,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackType: 0x83,
  CodecID: 0x86,
  Cluster: 0x1f43b675,
};

/** An EBML variable-length number at `at`: its value (with the length marker kept for ids), and its length. */
function vint(b: Uint8Array, at: number, keepMarker: boolean): [number, number] | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || at + len > b.length) return null;
  let v = keepMarker ? first : first & (0xff >> len);
  let allOnes = v === 0xff >> len;
  for (let i = 1; i < len; i++) {
    v = v * 256 + b[at + i]!;
    if (b[at + i] !== 0xff) allOnes = false;
  }
  return [!keepMarker && allOnes ? -1 : v, len]; // -1: unknown size
}

/** The elements in `b` from `start` to `end`: [id, data start, data end]; an unknown size runs to `end`. */
function* elements(b: Uint8Array, start: number, end: number): Generator<[number, number, number]> {
  let at = start;
  while (at < end) {
    const id = vint(b, at, true);
    if (!id) return;
    const size = vint(b, at + id[1], false);
    if (!size) return;
    const data = at + id[1] + size[1];
    const stop = size[0] < 0 ? end : Math.min(end, data + size[0]);
    yield [id[0], data, stop];
    if (size[0] < 0) return;
    at = stop;
  }
}

async function probeMatroska(read: ReadAt, size: number): Promise<MediaInfo> {
  // The track list comes before the first cluster in practice; read the start of the file to find it.
  const b = await read(0, Math.min(size, 4 * 1024 * 1024));
  let container: Container = "mkv";
  const video: Codec[] = [];
  const audio: Codec[] = [];
  for (const [id, s, e] of elements(b, 0, b.length)) {
    if (id === 0x1a45dfa3) {
      for (const [cid, cs, ce] of elements(b, s, e)) if (cid === EBML_ID.DocType && ascii(b, cs, ce - cs) === "webm") container = "webm";
    } else if (id === EBML_ID.Segment) {
      for (const [sid, ss, se] of elements(b, s, e)) {
        if (sid === EBML_ID.Cluster) break;
        if (sid !== EBML_ID.Tracks) continue;
        for (const [tid, ts, te] of elements(b, ss, se)) {
          if (tid !== EBML_ID.TrackEntry) continue;
          let type = 0;
          let codecId = "";
          for (const [fid, fs, fe] of elements(b, ts, te)) {
            if (fid === EBML_ID.TrackType) type = b[fe - 1] ?? 0;
            else if (fid === EBML_ID.CodecID) codecId = ascii(b, fs, fe - fs).replace(/\0+$/, "");
          }
          if (type !== 1 && type !== 2) continue;
          const known = MKV_CODECS.find(([re]) => re.test(codecId));
          const codec: Codec = known ? { id: codecId, name: known[1], mime: known[2] } : { id: codecId, name: codecId, mime: undefined };
          (type === 1 ? video : audio).push(codec);
        }
        break;
      }
    }
  }
  return { container, video, audio };
}

// ---- Can this browser play it? (C-15.3) --------------------------------------------------------------------------

export interface Browser {
  /** Whether a MIME type (with codecs) can play here. */
  supports(type: string): boolean;
  /** Chromium plays Matroska through <video> although it doesn't say so for "video/x-matroska". */
  chromium: boolean;
  /** Media Source Extensions (MediaSource, or Safari's ManagedMediaSource): Kino can rewrap MKV files (C-15.4). */
  mse: boolean;
}

export function thisBrowser(): Browser {
  const probe = document.createElement("video");
  type Ms = { isTypeSupported(t: string): boolean };
  const g = globalThis as { MediaSource?: Ms; ManagedMediaSource?: Ms };
  const ms = g.ManagedMediaSource ?? g.MediaSource;
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
  return {
    supports: (t) => (ms?.isTypeSupported(t) ?? false) || probe.canPlayType(t) !== "",
    chromium: brands.some((b) => /Chromium/.test(b.brand)) || /\bChrome\//.test(navigator.userAgent),
    mse: !!ms,
  };
}

const CONTAINER_NAMES: Record<Container, string> = {
  mp4: "MP4",
  mov: "MOV",
  webm: "WebM",
  mkv: "MKV",
  avi: "AVI",
  ts: "MPEG-TS",
  wmv: "WMV",
  flv: "FLV",
  unknown: "",
};

const WINDOWS = "Kino for Windows plays it.";

/**
 * Why this browser can't play the file, naming the container or codec (C-15.2), or null when it should play or the
 * file couldn't be read. A codec this reader doesn't know is given the benefit of the doubt.
 */
export function playProblem(info: MediaInfo, browser: Browser): string | null {
  const c = info.container;
  if (c === "avi" || c === "ts" || c === "wmv" || c === "flv")
    return `Browsers can't open ${CONTAINER_NAMES[c]} files. Use an MP4 or WebM copy, or Kino for Windows.`;
  if (c === "mkv" && !browser.chromium && !browser.supports("video/x-matroska"))
    return `This browser can't open MKV files. Chrome and Edge can, and ${WINDOWS}`;
  const fails = (x: Codec) => x.mime === null || (x.mime !== undefined && !browser.supports(x.mime));
  const v = info.video[0];
  if (v && fails(v)) {
    const hint = v.name.startsWith("HEVC")
      ? "HEVC plays only in Chrome or Edge on a PC with HEVC decoding. Use an H.264 copy, or Kino for Windows."
      : `Use an H.264, VP9 or AV1 copy, or Kino for Windows.`;
    return `This file's video is ${v.name}, which this browser can't decode. ${hint}`;
  }
  const a = info.audio[0];
  if (a && fails(a)) {
    const other = info.audio.slice(1).some((x) => !fails(x)) ? " (the browser plays only the first audio track)" : "";
    return (
      `This file's audio is ${a.name}, which this browser can't decode${other}, so it may play without sound. ` +
      `Use a copy with AAC or Opus audio, or Kino for Windows.`
    );
  }
  return null;
}

/** The whole check for a local file: read it, then ask the browser. Null when it should play or can't be read. */
export async function fileProblemOf(file: File, browser: Browser = thisBrowser()): Promise<string | null> {
  return (await inspectFile(file, browser)).problem;
}

export interface FileInspection {
  /** Why it can't fully play here (C-15.2), or null. */
  problem: string | null;
  /** A Matroska file's header (its tracks, embedded subtitles among them), or null. */
  header: MkvHeader | null;
  /** How Kino rewraps it for this browser (C-15.4), or null when the browser opens the file itself. */
  plan: RemuxPlan | null;
  /** Its chapters (C-12.12): Matroska's, or MP4's chpl; empty when it has none. */
  chapters: Chapter[];
}

/**
 * A local file, read: what can't play, and for Matroska its header and whether Kino rewraps it as MP4. `force`
 * rewraps any Matroska file it can (for tests).
 */
export function inspectFile(file: File, browser: Browser = thisBrowser(), force = false): Promise<FileInspection> {
  return inspectMedia(readerFor(file), file.size, browser, force);
}

/** The same for any reader: a file, or a direct link read in byte ranges (C-15.4). Never throws. */
export async function inspectMedia(read: ReadAt, size: number, browser: Browser = thisBrowser(), force = false): Promise<FileInspection> {
  try {
    const info = await probeMedia(read, size);
    let header: MkvHeader | null = null;
    let plan: RemuxPlan | null = null;
    if (info.container === "mkv" || info.container === "webm") {
      try {
        header = await readMkvHeader(read, size);
        plan = planRemux(header, browser, { force });
      } catch {
        // a broken header: the browser has its go
      }
    }
    const chapters = header?.chapters ?? info.chapters ?? [];
    return { problem: plan ? remuxProblem(plan) : playProblem(info, browser), header, plan, chapters };
  } catch {
    return { problem: null, header: null, plan: null, chapters: [] };
  }
}

/** A rewrapped file plays, but without sound when none of its audio tracks can play here. */
export function remuxProblem(plan: RemuxPlan): string | null {
  const a = plan.unplayableAudio[0];
  if (plan.audio || !a) return null;
  const name = MKV_CODECS.find(([re]) => re.test(a.codecId))?.[1] ?? a.codecId;
  return (
    `This file's audio is ${name}, which this browser can't decode, so it plays without sound. ` +
    `Use a copy with AAC or Opus audio, or Kino for Windows.`
  );
}
