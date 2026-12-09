// A small Matroska (MKV, WebM) demuxer (C-15.4, C-17.4): the header (Info, Tracks, Cues), clusters read one at a time
// into frames, and the text subtitle tracks read out whole. It reads slices of the File, never all of it at once, and
// decodes nothing: frames go to the fragmented-MP4 muxer (core/fmp4.ts) as they are, and text cues to the subtitle
// layer. Pure apart from the reads, so it is unit tested with files the tests write themselves.
import type { ReadAt } from "./formats";
import { type Chapter, tidyChapters } from "./chapters";
import type { Cue } from "./subs";

export const ID = {
  EBML: 0x1a45dfa3,
  DocType: 0x4282,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekID: 0x53ab,
  SeekPosition: 0x53ac,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackType: 0x83,
  FlagEnabled: 0xb9,
  FlagDefault: 0x88,
  FlagForced: 0x55aa,
  DefaultDuration: 0x23e383,
  Name: 0x536e,
  Language: 0x22b59c,
  LanguageBCP47: 0x22b59d,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  DisplayWidth: 0x54b0,
  DisplayHeight: 0x54ba,
  DisplayUnit: 0x54b2,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  OutputSamplingFrequency: 0x78b5,
  Channels: 0x9f,
  BitDepth: 0x6264,
  ContentEncodings: 0x6d80,
  ContentEncoding: 0x6240,
  ContentEncodingScope: 0x5032,
  ContentEncodingType: 0x5033,
  ContentCompression: 0x5034,
  ContentCompAlgo: 0x4254,
  ContentCompSettings: 0x4255,
  ContentEncryption: 0x5035,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  BlockGroup: 0xa0,
  Block: 0xa1,
  BlockDuration: 0x9b,
  ReferenceBlock: 0xfb,
  Tags: 0x1254c367,
  Chapters: 0x1043a770,
  EditionEntry: 0x45b9,
  EditionFlagDefault: 0x45db,
  ChapterAtom: 0xb6,
  ChapterTimeStart: 0x91,
  ChapterFlagHidden: 0x98,
  ChapterDisplay: 0x80,
  ChapString: 0x85,
  Attachments: 0x1941a469,
  Void: 0xec,
} as const;

/** Elements that sit directly in the Segment: one of them ends a cluster of unknown size. */
const TOP_LEVEL: ReadonlySet<number> = new Set([
  ID.Cluster,
  ID.Cues,
  ID.Tags,
  ID.Chapters,
  ID.Attachments,
  ID.SeekHead,
  ID.Info,
  ID.Tracks,
]);

export type TrackKind = "video" | "audio" | "subtitle" | "other";

export interface MkvTrack {
  number: number;
  kind: TrackKind;
  codecId: string;
  codecPrivate: Uint8Array | null;
  /** Nanoseconds per frame, when the file says. */
  defaultDuration: number | null;
  name: string;
  language: string;
  isDefault: boolean;
  forced: boolean;
  enabled: boolean;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  sampleRate: number;
  outputSampleRate: number;
  channels: number;
  bitDepth: number;
  /** Header stripping (ContentCompAlgo 3): bytes taken off the front of every frame, put back on reading. */
  stripped: Uint8Array | null;
  /** Frames are zlib-compressed (ContentCompAlgo 0): only text subtitles are read then. */
  zlib: boolean;
  /** Encrypted or compressed in a way this reader can't undo. */
  unreadable: boolean;
}

export interface CuePoint {
  /** Seconds. */
  time: number;
  /** Absolute file offset of the cluster. */
  cluster: number;
}

export interface MkvHeader {
  docType: string;
  /** Nanoseconds per timecode unit (1 000 000 = milliseconds). */
  timecodeScale: number;
  /** Seconds, when the file says. */
  duration: number | null;
  tracks: MkvTrack[];
  /** Keyframe positions for seeking, sorted by time (empty when the file has none). */
  cues: CuePoint[];
  /** Where the Segment's data starts (positions in SeekHead and Cues count from here). */
  segmentStart: number;
  /** Where the Segment ends (the file's end for an unknown size). */
  segmentEnd: number;
  /** The first cluster's offset, or null when there is none. */
  firstCluster: number | null;
  /** The default edition's chapters (C-12.12), hidden ones left out. */
  chapters: Chapter[];
}

export interface Frame {
  track: number;
  /** Presentation time in nanoseconds. */
  time: number;
  key: boolean;
  /** Nanoseconds, from BlockDuration (subtitles) or the lace's share of it. */
  duration: number | null;
  data: Uint8Array;
}

export interface Cluster {
  /** Absolute offset of this cluster. */
  at: number;
  /** Seconds. */
  time: number;
  frames: Frame[];
  /** Where the next element starts. */
  next: number;
}

// ---- EBML reading ---------------------------------------------------------------------------------------------------

/** An EBML variable-length number at `at`: [value, length]; the id form keeps its length marker; -1 = unknown size. */
export function vint(b: Uint8Array, at: number, keepMarker: boolean): [number, number] | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  let len = 1;
  while (!(first & (0x80 >> (len - 1)))) len++;
  if (at + len > b.length) return null;
  let v = keepMarker ? first : first & (0xff >> len);
  let allOnes = v === 0xff >> len;
  for (let i = 1; i < len; i++) {
    v = v * 256 + b[at + i]!;
    if (b[at + i] !== 0xff) allOnes = false;
  }
  return [!keepMarker && allOnes ? -1 : v, len];
}

export interface Element {
  id: number;
  /** Offset of the element's first byte (its id). */
  start: number;
  /** Offset of its data. */
  data: number;
  /** Data length, or -1 when unknown. */
  size: number;
}

/** The element header at `at` in `b`, or null when it is cut off or broken. */
export function elementAt(b: Uint8Array, at: number): Element | null {
  const id = vint(b, at, true);
  if (!id || id[1] > 4) return null;
  const size = vint(b, at + id[1], false);
  if (!size) return null;
  return { id: id[0], start: at, data: at + id[1] + size[1], size: size[0] };
}

/** The children of `b` from `start` to `end`: [id, data start, data end]; an unknown size runs to `end`. */
export function* children(b: Uint8Array, start: number, end: number): Generator<[number, number, number]> {
  let at = start;
  while (at < end) {
    const e = elementAt(b, at);
    if (!e) return;
    const stop = e.size < 0 ? end : Math.min(end, e.data + e.size);
    yield [e.id, e.data, stop];
    if (e.size < 0) return;
    at = stop;
  }
}

export function uint(b: Uint8Array, s: number, e: number): number {
  let v = 0;
  for (let i = s; i < e; i++) v = v * 256 + b[i]!;
  return v;
}

function sint(b: Uint8Array, s: number, e: number): number {
  if (e <= s) return 0;
  let v = uint(b, s, e);
  const bits = (e - s) * 8;
  if (b[s]! & 0x80) v -= 2 ** bits;
  return v;
}

function float(b: Uint8Array, s: number, e: number): number {
  const dv = new DataView(b.buffer, b.byteOffset + s, e - s);
  return e - s === 4 ? dv.getFloat32(0) : e - s === 8 ? dv.getFloat64(0) : 0;
}

const text = (b: Uint8Array, s: number, e: number) => new TextDecoder().decode(b.subarray(s, e)).replace(/\0+$/, "");

// ---- The header ---------------------------------------------------------------------------------------------------

/** The most read for one header element (Tracks with big CodecPrivate data, Cues of a long film). */
const MAX_HEADER_ELEMENT = 64 * 1024 * 1024;

/** Reads the EBML header, Info, Tracks and Cues (following SeekHead to them when they come after the clusters). */
export async function readMkvHeader(read: ReadAt, size: number): Promise<MkvHeader> {
  const head = await read(0, 64);
  const ebml = elementAt(head, 0);
  if (!ebml || ebml.id !== ID.EBML || ebml.size < 0) throw new Error("not a Matroska file");
  const ebmlBody = await read(ebml.data, ebml.size);
  let docType = "matroska";
  for (const [id, s, e] of children(ebmlBody, 0, ebmlBody.length)) if (id === ID.DocType) docType = text(ebmlBody, s, e);
  const segAt = ebml.data + ebml.size;
  const segHead = await read(segAt, 16);
  const seg = elementAt(segHead, 0);
  if (!seg || seg.id !== ID.Segment) throw new Error("no Segment");
  const segmentStart = segAt + (seg.data - seg.start);
  const segmentEnd = seg.size < 0 ? size : Math.min(size, segmentStart + seg.size);
  const header: MkvHeader = {
    docType,
    timecodeScale: 1_000_000,
    duration: null,
    tracks: [],
    cues: [],
    segmentStart,
    segmentEnd,
    firstCluster: null,
    chapters: [],
  };
  let rawDuration: number | null = null;
  const seeks = new Map<number, number>();
  let haveTracks = false;
  let haveCues = false;
  let haveInfo = false;
  let haveChapters = false;

  const readElement = async (at: number, want: number) => {
    const h = await read(at, 16);
    const e = elementAt(h, 0);
    if (!e || e.id !== want || e.size < 0 || e.size > MAX_HEADER_ELEMENT) return null;
    return read(at + (e.data - e.start), e.size);
  };
  const take = (id: number, body: Uint8Array) => {
    if (id === ID.Info) {
      haveInfo = true;
      for (const [cid, s, e] of children(body, 0, body.length)) {
        if (cid === ID.TimecodeScale) header.timecodeScale = uint(body, s, e) || 1_000_000;
        else if (cid === ID.Duration) rawDuration = float(body, s, e);
      }
    } else if (id === ID.Tracks) {
      haveTracks = true;
      header.tracks = parseTracks(body);
    } else if (id === ID.Chapters) {
      haveChapters = true;
      header.chapters = parseChapters(body);
    } else if (id === ID.Cues) {
      haveCues = true;
      header.cues = parseCues(body, segmentStart);
    } else if (id === ID.SeekHead) {
      for (const [sid, s, e] of children(body, 0, body.length)) {
        if (sid !== ID.Seek) continue;
        let target = 0;
        let pos = -1;
        for (const [fid, fs, fe] of children(body, s, e)) {
          if (fid === ID.SeekID) target = uint(body, fs, fe);
          else if (fid === ID.SeekPosition) pos = uint(body, fs, fe);
        }
        if (target && pos >= 0 && !seeks.has(target)) seeks.set(target, segmentStart + pos);
      }
    }
  };

  // The elements before the first cluster.
  let at = segmentStart;
  for (let n = 0; n < 1000 && at < segmentEnd; n++) {
    const h = await read(at, 16);
    const e = elementAt(h, 0);
    if (!e) break;
    const dataAt = at + (e.data - e.start);
    if (e.id === ID.Cluster) {
      header.firstCluster = at;
      break;
    }
    if (e.size < 0) break;
    if ([ID.Info, ID.Tracks, ID.Cues, ID.SeekHead, ID.Chapters].includes(e.id as never) && e.size <= MAX_HEADER_ELEMENT)
      take(e.id, await read(dataAt, e.size));
    at = dataAt + e.size;
  }
  // Those that come later (Cues usually do), by the SeekHead.
  for (const [id, done] of [
    [ID.Info, haveInfo],
    [ID.Tracks, haveTracks],
    [ID.Cues, haveCues],
    [ID.Chapters, haveChapters],
  ] as const) {
    const pos = seeks.get(id);
    if (done || pos === undefined || pos >= segmentEnd) continue;
    const body = await readElement(pos, id);
    if (body) take(id, body);
  }
  if (rawDuration !== null && rawDuration > 0) header.duration = (rawDuration * header.timecodeScale) / 1e9;
  for (const c of header.cues) c.time = (c.time * header.timecodeScale) / 1e9;
  return header;
}

function parseTracks(b: Uint8Array): MkvTrack[] {
  const tracks: MkvTrack[] = [];
  for (const [id, s, e] of children(b, 0, b.length)) {
    if (id !== ID.TrackEntry) continue;
    const t: MkvTrack = {
      number: 0,
      kind: "other",
      codecId: "",
      codecPrivate: null,
      defaultDuration: null,
      name: "",
      language: "eng",
      isDefault: true,
      forced: false,
      enabled: true,
      width: 0,
      height: 0,
      displayWidth: 0,
      displayHeight: 0,
      sampleRate: 8000,
      outputSampleRate: 0,
      channels: 1,
      bitDepth: 0,
      stripped: null,
      zlib: false,
      unreadable: false,
    };
    let bcp47 = "";
    for (const [fid, fs, fe] of children(b, s, e)) {
      switch (fid) {
        case ID.TrackNumber:
          t.number = uint(b, fs, fe);
          break;
        case ID.TrackType: {
          const type = uint(b, fs, fe);
          t.kind = type === 1 ? "video" : type === 2 ? "audio" : type === 17 ? "subtitle" : "other";
          break;
        }
        case ID.CodecID:
          t.codecId = text(b, fs, fe);
          break;
        case ID.CodecPrivate:
          t.codecPrivate = b.slice(fs, fe);
          break;
        case ID.DefaultDuration:
          t.defaultDuration = uint(b, fs, fe) || null;
          break;
        case ID.Name:
          t.name = text(b, fs, fe);
          break;
        case ID.Language:
          t.language = text(b, fs, fe);
          break;
        case ID.LanguageBCP47:
          bcp47 = text(b, fs, fe);
          break;
        case ID.FlagDefault:
          t.isDefault = uint(b, fs, fe) !== 0;
          break;
        case ID.FlagForced:
          t.forced = uint(b, fs, fe) !== 0;
          break;
        case ID.FlagEnabled:
          t.enabled = uint(b, fs, fe) !== 0;
          break;
        case ID.Video:
          for (const [vid, vs, ve] of children(b, fs, fe)) {
            if (vid === ID.PixelWidth) t.width = uint(b, vs, ve);
            else if (vid === ID.PixelHeight) t.height = uint(b, vs, ve);
            else if (vid === ID.DisplayWidth) t.displayWidth = uint(b, vs, ve);
            else if (vid === ID.DisplayHeight) t.displayHeight = uint(b, vs, ve);
          }
          break;
        case ID.Audio:
          for (const [aid, as, ae] of children(b, fs, fe)) {
            if (aid === ID.SamplingFrequency) t.sampleRate = float(b, as, ae);
            else if (aid === ID.OutputSamplingFrequency) t.outputSampleRate = float(b, as, ae);
            else if (aid === ID.Channels) t.channels = uint(b, as, ae);
            else if (aid === ID.BitDepth) t.bitDepth = uint(b, as, ae);
          }
          break;
        case ID.ContentEncodings:
          readEncodings(b, fs, fe, t);
          break;
      }
    }
    if (bcp47) t.language = bcp47;
    if (t.displayWidth === 0) t.displayWidth = t.width;
    if (t.displayHeight === 0) t.displayHeight = t.height;
    if (t.number > 0) tracks.push(t);
  }
  return tracks;
}

function readEncodings(b: Uint8Array, s: number, e: number, t: MkvTrack) {
  for (const [id, es, ee] of children(b, s, e)) {
    if (id !== ID.ContentEncoding) continue;
    let type = 0;
    let scope = 1;
    let algo = 0;
    let settings: Uint8Array | null = null;
    let compressed = false;
    for (const [fid, fs, fe] of children(b, es, ee)) {
      if (fid === ID.ContentEncodingType) type = uint(b, fs, fe);
      else if (fid === ID.ContentEncodingScope) scope = uint(b, fs, fe);
      else if (fid === ID.ContentEncryption) type = 1;
      else if (fid === ID.ContentCompression) {
        compressed = true;
        for (const [cid, cs, ce] of children(b, fs, fe)) {
          if (cid === ID.ContentCompAlgo) algo = uint(b, cs, ce);
          else if (cid === ID.ContentCompSettings) settings = b.slice(cs, ce);
        }
      }
    }
    if (!(scope & 1)) continue; // only the private data, not the frames
    if (type !== 0 || !compressed) t.unreadable = true;
    else if (algo === 3) t.stripped = settings ?? new Uint8Array(0);
    else if (algo === 0) t.zlib = true;
    else t.unreadable = true;
  }
}

/** The default edition (else the first), its visible top-level chapters: start (ns) and first display string. */
function parseChapters(b: Uint8Array): Chapter[] {
  const editions: { isDefault: boolean; chapters: Chapter[] }[] = [];
  for (const [id, s, e] of children(b, 0, b.length)) {
    if (id !== ID.EditionEntry) continue;
    const ed = { isDefault: false, chapters: [] as Chapter[] };
    for (const [cid, cs, ce] of children(b, s, e)) {
      if (cid === ID.EditionFlagDefault) ed.isDefault = uint(b, cs, ce) !== 0;
      if (cid !== ID.ChapterAtom) continue;
      let start = -1;
      let hidden = false;
      let title = "";
      for (const [aid, as, ae] of children(b, cs, ce)) {
        if (aid === ID.ChapterTimeStart) start = uint(b, as, ae);
        else if (aid === ID.ChapterFlagHidden) hidden = uint(b, as, ae) !== 0;
        else if (aid === ID.ChapterDisplay && !title)
          for (const [did, ds, de] of children(b, as, ae)) if (did === ID.ChapString) title = text(b, ds, de);
      }
      if (start >= 0 && !hidden) ed.chapters.push({ time: start / 1e9, title });
    }
    editions.push(ed);
  }
  return tidyChapters((editions.find((e) => e.isDefault) ?? editions[0])?.chapters ?? []);
}

function parseCues(b: Uint8Array, segmentStart: number): CuePoint[] {
  const cues: CuePoint[] = [];
  for (const [id, s, e] of children(b, 0, b.length)) {
    if (id !== ID.CuePoint) continue;
    let time = -1;
    let cluster = -1;
    for (const [fid, fs, fe] of children(b, s, e)) {
      if (fid === ID.CueTime) time = uint(b, fs, fe);
      else if (fid === ID.CueTrackPositions && cluster < 0)
        for (const [pid, ps, pe] of children(b, fs, fe)) if (pid === ID.CueClusterPosition) cluster = segmentStart + uint(b, ps, pe);
    }
    if (time >= 0 && cluster >= 0) cues.push({ time, cluster });
  }
  return cues.sort((a, b) => a.time - b.time);
}

/** The cluster to start reading at to show `seconds`: the last cue at or before it (the first cluster without cues). */
export function cueBefore(h: MkvHeader, seconds: number): number | null {
  let lo = 0;
  let hi = h.cues.length - 1;
  let best: CuePoint | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (h.cues[mid]!.time <= seconds) {
      best = h.cues[mid]!;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best?.cluster ?? h.firstCluster;
}

// ---- Clusters and blocks ------------------------------------------------------------------------------------------

/** The most read for one cluster (real ones hold a few seconds: a few MB). */
const MAX_CLUSTER = 256 * 1024 * 1024;

/**
 * Reads the cluster at `at` (or skips whatever else is there): its frames for the `wanted` tracks, decoded from
 * laces, with header stripping undone. Null at the end of the segment.
 */
export async function readCluster(read: ReadAt, h: MkvHeader, at: number, wanted: ReadonlySet<number>): Promise<Cluster | null> {
  for (let n = 0; n < 10_000 && at < h.segmentEnd; n++) {
    const head = await read(at, 16);
    const e = elementAt(head, 0);
    if (!e) return null;
    const dataAt = at + (e.data - e.start);
    if (e.id !== ID.Cluster) {
      if (e.size < 0) return null; // nothing to skip to
      at = dataAt + e.size;
      continue;
    }
    // An unknown size runs to the next top-level element: read a window and grow it until one shows up.
    let len = e.size >= 0 ? Math.min(e.size, MAX_CLUSTER) : 4 * 1024 * 1024;
    for (;;) {
      const body = await read(dataAt, Math.min(len, h.segmentEnd - dataAt));
      const parsed = parseCluster(body, h, wanted, e.size < 0);
      const complete = e.size >= 0 || parsed.end !== null || dataAt + body.length >= h.segmentEnd;
      if (complete || len >= MAX_CLUSTER) {
        const end = e.size >= 0 ? dataAt + e.size : dataAt + (parsed.end ?? body.length);
        return { at, time: (parsed.timecode * h.timecodeScale) / 1e9, frames: parsed.frames, next: end };
      }
      len *= 2;
    }
  }
  return null;
}

function parseCluster(
  b: Uint8Array,
  h: MkvHeader,
  wanted: ReadonlySet<number>,
  unknownSize: boolean,
): { timecode: number; frames: Frame[]; end: number | null } {
  let timecode = 0;
  const frames: Frame[] = [];
  let at = 0;
  while (at < b.length) {
    const e = elementAt(b, at);
    if (!e) break;
    if (unknownSize && TOP_LEVEL.has(e.id)) return { timecode, frames, end: at };
    if (e.size < 0 || e.data + e.size > b.length) break; // cut off by the window
    const end = e.data + e.size;
    if (e.id === ID.Timecode) timecode = uint(b, e.data, end);
    else if (e.id === ID.SimpleBlock) block(b, e.data, end, timecode, null, null, h, wanted, frames);
    else if (e.id === ID.BlockGroup) {
      let blockAt: [number, number] | null = null;
      let duration: number | null = null;
      let referenced = false;
      for (const [id, s, ee] of children(b, e.data, end)) {
        if (id === ID.Block) blockAt = [s, ee];
        else if (id === ID.BlockDuration) duration = uint(b, s, ee);
        else if (id === ID.ReferenceBlock) referenced = true;
      }
      if (blockAt) block(b, blockAt[0], blockAt[1], timecode, duration, !referenced, h, wanted, frames);
    }
    at = end;
  }
  return { timecode, frames, end: null };
}

function block(
  b: Uint8Array,
  s: number,
  e: number,
  clusterTime: number,
  duration: number | null,
  /** A Block in a BlockGroup: a keyframe when it references nothing; null for a SimpleBlock (its flag says). */
  groupKey: boolean | null,
  h: MkvHeader,
  wanted: ReadonlySet<number>,
  out: Frame[],
) {
  const tn = vint(b, s, false);
  if (!tn || s + tn[1] + 3 > e) return;
  const track = tn[0];
  if (!wanted.has(track)) return;
  const t = h.tracks.find((x) => x.number === track);
  let at = s + tn[1];
  const rel = sint(b, at, at + 2);
  const flags = b[at + 2]!;
  at += 3;
  const key = groupKey ?? !!(flags & 0x80);
  const time = (clusterTime + rel) * h.timecodeScale;
  const durNs = duration !== null ? duration * h.timecodeScale : null;
  const lacing = (flags >> 1) & 3;
  const sizes = laceSizes(b, at, e, lacing);
  if (!sizes) return;
  at = sizes.at;
  const per = durNs !== null && sizes.sizes.length > 1 ? durNs / sizes.sizes.length : durNs;
  const step = t?.defaultDuration ?? per ?? 0;
  sizes.sizes.forEach((len, i) => {
    let data = b.subarray(at, at + len);
    at += len;
    if (t?.stripped && t.stripped.length) {
      const joined = new Uint8Array(t.stripped.length + data.length);
      joined.set(t.stripped);
      joined.set(data, t.stripped.length);
      data = joined;
    }
    out.push({ track, time: time + i * step, key, duration: per, data });
  });
}

/** Frame sizes in a block's lace (none, Xiph, fixed or EBML), and where the first frame starts. */
function laceSizes(b: Uint8Array, at: number, e: number, lacing: number): { sizes: number[]; at: number } | null {
  if (lacing === 0) return { sizes: [e - at], at };
  if (at >= e) return null;
  const count = b[at]! + 1;
  at++;
  const sizes: number[] = [];
  if (lacing === 2) {
    const each = Math.floor((e - at) / count);
    for (let i = 0; i < count; i++) sizes.push(each);
    return { sizes, at };
  }
  if (lacing === 1) {
    for (let i = 0; i < count - 1; i++) {
      let n = 0;
      for (;;) {
        if (at >= e) return null;
        const v = b[at++]!;
        n += v;
        if (v !== 255) break;
      }
      sizes.push(n);
    }
  } else {
    const first = vint(b, at, false);
    if (!first) return null;
    at += first[1];
    sizes.push(first[0]);
    for (let i = 1; i < count - 1; i++) {
      const d = vint(b, at, false);
      if (!d) return null;
      at += d[1];
      const bias = 2 ** (7 * d[1] - 1) - 1;
      sizes.push(sizes[i - 1]! + d[0] - bias);
    }
  }
  const used = sizes.reduce((a, x) => a + x, 0);
  const last = e - at - used;
  if (last < 0 || sizes.some((x) => x < 0)) return null;
  sizes.push(last);
  return { sizes, at };
}

// ---- Text subtitle tracks (C-17.4) --------------------------------------------------------------------------------

/** Text subtitle codecs Kino reads from a Matroska file (bitmap ones, PGS and VobSub, it can't draw). */
export const TEXT_SUB_CODECS = ["S_TEXT/UTF8", "S_TEXT/ASCII", "S_TEXT/ASS", "S_TEXT/SSA", "S_TEXT/WEBVTT", "S_ASS", "S_SSA"];

export const isTextSubtitle = (t: MkvTrack) => t.kind === "subtitle" && TEXT_SUB_CODECS.includes(t.codecId) && !t.unreadable;

/** "English · Signs", "Track 3": what the Subtitles panel calls an embedded track. */
export function trackLabel(t: MkvTrack): string {
  const lang = t.language && t.language !== "und" ? languageName(t.language) : "";
  const parts = [t.name, lang, t.forced ? "forced" : ""].filter(Boolean);
  return parts.length ? [...new Set(parts)].join(" · ") : `Track ${t.number}`;
}

function languageName(code: string): string {
  const two: Record<string, string> = { eng: "en", fre: "fr", fra: "fr", ger: "de", deu: "de", spa: "es", ita: "it", jpn: "ja", por: "pt" };
  const tag = two[code] ?? code;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(tag) ?? code;
  } catch {
    return code;
  }
}

/** One frame of a text track as a cue: SRT-like text, an ASS event line (ReadOrder, Layer, Style, …, Text), or VTT. */
export function frameToCue(t: MkvTrack, f: Frame, text: string): Cue | null {
  const start = f.time / 1e9;
  const end = start + (f.duration ?? 0) / 1e9;
  let body = text;
  if (/SSA|ASS/.test(t.codecId)) {
    // ReadOrder, Layer, Style, Name, MarginL, MarginR, MarginV, Effect, Text: the text is after the 8th comma.
    const parts = text.split(",");
    body = parts.length > 8 ? parts.slice(8).join(",") : text;
    body = body
      .replace(/\{[^}]*\\p[1-9][^}]*\}[\s\S]*?(\{[^}]*\\p0[^}]*\}|$)/g, "")
      .replace(/\{[^}]*\}/g, "")
      .replace(/\\N/gi, "\n")
      .replace(/\\h/g, " ");
  } else
    body = body
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ");
  body = body.replace(/\r/g, "").trim();
  if (!body || !(end > start)) return null;
  return { start, end, text: body };
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Every cue of a text subtitle track, read cluster by cluster from the start (subtitles are spread through the whole
 * file). `onProgress` gets 0–1; `signal` stops it.
 */
export async function readTextTrack(
  read: ReadAt,
  h: MkvHeader,
  track: number,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Cue[]> {
  const t = h.tracks.find((x) => x.number === track);
  if (!t || !isTextSubtitle(t)) throw new Error("not a text subtitle track");
  const cues: Cue[] = [];
  const wanted = new Set([track]);
  let at = h.firstCluster;
  const span = Math.max(1, h.segmentEnd - (h.firstCluster ?? 0));
  while (at !== null && at < h.segmentEnd) {
    if (signal?.aborted) throw signal.reason ?? new DOMException("stopped", "AbortError");
    const c = await readCluster(read, h, at, wanted);
    if (!c) break;
    for (const f of c.frames) {
      const bytes = t.zlib ? await inflate(f.data) : f.data;
      const cue = frameToCue(t, f, new TextDecoder().decode(bytes));
      if (cue) cues.push(cue);
    }
    at = c.next;
    onProgress?.(Math.min(1, (at - (h.firstCluster ?? 0)) / span));
  }
  onProgress?.(1);
  return cues.sort((a, b) => a.start - b.start);
}
