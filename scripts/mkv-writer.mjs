// A tiny Matroska writer for tests (unit tests and the browser test): EBML elements, tracks, clusters of SimpleBlocks
// or BlockGroups (with lacing), Cues and a SeekHead. Not part of the app.

/** An EBML id's bytes (ids keep their length marker). */
const idBytes = (id) => {
  const out = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 255);
  return out;
};

/** A size as an 8-byte EBML number (always 8 bytes: simple, and valid); -1 = unknown size. */
const sizeBytes = (n) => {
  if (n < 0) return [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  const out = [0x01];
  for (let i = 6; i >= 0; i--) out.push(Math.floor(n / 2 ** (8 * i)) & 255);
  return out;
};

export function concat(parts) {
  const list = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of list) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const el = (id, ...body) => {
  const data = concat(body);
  return concat([idBytes(id), sizeBytes(data.length), data]);
};
export const elUnknown = (id, ...body) => concat([idBytes(id), sizeBytes(-1), concat(body)]);
export const uintEl = (id, n) => {
  const b = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) b.unshift(v & 255);
  return el(id, b.length ? b : [0]);
};
export const floatEl = (id, x) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, x);
  return el(id, b);
};
export const strEl = (id, s) => el(id, new TextEncoder().encode(s));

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
  TrackUID: 0x73c5,
  TrackType: 0x83,
  FlagDefault: 0x88,
  FlagForced: 0x55aa,
  DefaultDuration: 0x23e383,
  Name: 0x536e,
  Language: 0x22b59c,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  DisplayWidth: 0x54b0,
  DisplayHeight: 0x54ba,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
  ContentEncodings: 0x6d80,
  ContentEncoding: 0x6240,
  ContentCompression: 0x5034,
  ContentCompAlgo: 0x4254,
  ContentCompSettings: 0x4255,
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
  Chapters: 0x1043a770,
  EditionEntry: 0x45b9,
  EditionFlagDefault: 0x45db,
  ChapterAtom: 0xb6,
  ChapterUID: 0x73c4,
  ChapterTimeStart: 0x91,
  ChapterFlagHidden: 0x98,
  ChapterDisplay: 0x80,
  ChapString: 0x85,
};

/**
 * A track: { number, type: 1 video | 2 audio | 17 subtitle, codec, private?, width?, height?, displayWidth?,
 * displayHeight?, rate?, channels?, name?, language?, isDefault?, forced?, defaultDuration?, strip? (header
 * stripping bytes), zlib? }.
 */
export function trackEntry(t) {
  const parts = [uintEl(ID.TrackNumber, t.number), uintEl(ID.TrackUID, t.number), uintEl(ID.TrackType, t.type), strEl(ID.CodecID, t.codec)];
  if (t.private) parts.push(el(ID.CodecPrivate, t.private));
  if (t.name) parts.push(strEl(ID.Name, t.name));
  if (t.language) parts.push(strEl(ID.Language, t.language));
  if (t.isDefault === false) parts.push(uintEl(ID.FlagDefault, 0));
  if (t.forced) parts.push(uintEl(ID.FlagForced, 1));
  if (t.defaultDuration) parts.push(uintEl(ID.DefaultDuration, t.defaultDuration));
  if (t.type === 1) {
    const v = [uintEl(ID.PixelWidth, t.width ?? 320), uintEl(ID.PixelHeight, t.height ?? 240)];
    if (t.displayWidth) v.push(uintEl(ID.DisplayWidth, t.displayWidth), uintEl(ID.DisplayHeight, t.displayHeight));
    parts.push(el(ID.Video, ...v));
  }
  if (t.type === 2) parts.push(el(ID.Audio, floatEl(ID.SamplingFrequency, t.rate ?? 48000), uintEl(ID.Channels, t.channels ?? 2)));
  if (t.strip || t.zlib) {
    const comp = t.zlib ? [uintEl(ID.ContentCompAlgo, 0)] : [uintEl(ID.ContentCompAlgo, 3), el(ID.ContentCompSettings, t.strip)];
    parts.push(el(ID.ContentEncodings, el(ID.ContentEncoding, el(ID.ContentCompression, ...comp))));
  }
  return el(ID.TrackEntry, ...parts);
}

/** A SimpleBlock or Block body: track, relative time, flags, then the data (one frame, or a lace). */
export function blockBody(track, rel, flags, data) {
  const t = [0x80 | track]; // tracks under 127
  const r = rel & 0xffff;
  return concat([t, [r >> 8, r & 255], [flags], data]);
}

/** Frames as a lace: kind 1 Xiph, 2 fixed, 3 EBML. Returns [flag bits, bytes]. */
export function lace(kind, frames) {
  const head = [frames.length - 1];
  if (kind === 1)
    for (const f of frames.slice(0, -1)) {
      let n = f.length;
      while (n >= 255) {
        head.push(255);
        n -= 255;
      }
      head.push(n);
    }
  if (kind === 3) {
    const ebml = (n) => [0x40 | (n >> 8), n & 255]; // 2-byte EBML numbers
    head.push(...ebml(frames[0].length));
    for (let i = 1; i < frames.length - 1; i++) {
      const d = frames[i].length - frames[i - 1].length + 8191; // signed, biased (2-byte form)
      head.push(0x40 | (d >> 8), d & 255);
    }
  }
  return [kind << 1, concat([head, ...frames])];
}

/**
 * A whole file: { docType, timecodeScale, duration (in timecode units), tracks, clusters: [{ time, blocks: [{ track,
 * rel, key, data | lace: [kind, frames], group?: { duration, reference } }] , unknownSize? }], cues: true (after the
 * clusters, found by a SeekHead) }.
 */
export function writeMkv(spec) {
  const scale = spec.timecodeScale ?? 1_000_000;
  const ebml = el(ID.EBML, strEl(ID.DocType, spec.docType ?? "matroska"));
  const info = el(ID.Info, uintEl(ID.TimecodeScale, scale), ...(spec.duration ? [floatEl(ID.Duration, spec.duration)] : []));
  const tracks = concat([
    el(ID.Tracks, ...spec.tracks.map(trackEntry)),
    // Chapters: editions of { isDefault?, chapters: [{ ms, title, hidden? }] }.
    ...(spec.editions
      ? [
          el(
            ID.Chapters,
            ...spec.editions.map((ed) =>
              el(
                ID.EditionEntry,
                ...(ed.isDefault ? [uintEl(ID.EditionFlagDefault, 1)] : []),
                ...ed.chapters.map((c, i) =>
                  el(
                    ID.ChapterAtom,
                    uintEl(ID.ChapterUID, i + 1),
                    uintEl(ID.ChapterTimeStart, c.ms * 1_000_000),
                    ...(c.hidden ? [uintEl(ID.ChapterFlagHidden, 1)] : []),
                    el(ID.ChapterDisplay, strEl(ID.ChapString, c.title)),
                  ),
                ),
              ),
            ),
          ),
        ]
      : []),
  ]);
  const clusters = spec.clusters.map((c) => {
    const blocks = c.blocks.map((b) => {
      const [laceFlags, data] = b.lace ? lace(b.lace[0], b.lace[1]) : [0, b.data];
      if (b.group) {
        const g = [el(ID.Block, blockBody(b.track, b.rel, laceFlags, data))];
        if (b.group.duration !== undefined) g.push(uintEl(ID.BlockDuration, b.group.duration));
        if (b.group.reference) g.push(el(ID.ReferenceBlock, [0xff]));
        return el(ID.BlockGroup, ...g);
      }
      return el(ID.SimpleBlock, blockBody(b.track, b.rel, (b.key ? 0x80 : 0) | laceFlags, data));
    });
    return (c.unknownSize ? elUnknown : el)(ID.Cluster, uintEl(ID.Timecode, c.time), ...blocks);
  });
  // Layout: SeekHead (fixed size, filled in below), Info, Tracks, clusters, Cues.
  // Positions are 7-byte numbers, so the SeekHead's size doesn't depend on them.
  const seekHeadSize = (cuesAt) => {
    const entry = (id, pos) => el(ID.Seek, el(ID.SeekID, idBytes(id)), el(ID.SeekPosition, sizeBytes(pos).slice(1)));
    const head = el(ID.SeekHead, entry(ID.Info, 0), ...(spec.cues ? [entry(ID.Cues, cuesAt)] : []));
    return el(ID.SeekHead, entry(ID.Info, head.length), ...(spec.cues ? [entry(ID.Cues, cuesAt)] : []));
  };
  const probe = seekHeadSize(0);
  const before = probe.length + info.length + tracks.length;
  const clusterPos = [];
  let at = before;
  for (const c of clusters) {
    clusterPos.push(at);
    at += c.length;
  }
  const cuesPos = at;
  const cues = spec.cues
    ? el(
        ID.Cues,
        ...spec.clusters.map((c, i) =>
          el(
            ID.CuePoint,
            uintEl(ID.CueTime, c.time),
            el(ID.CueTrackPositions, uintEl(ID.CueTrack, 1), uintEl(ID.CueClusterPosition, clusterPos[i])),
          ),
        ),
      )
    : new Uint8Array(0);
  const seekHead = seekHeadSize(spec.cues ? cuesPos : 0);
  const body = concat([seekHead, info, tracks, ...clusters, cues]);
  return concat([ebml, el(ID.Segment, body)]);
}
