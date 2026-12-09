// Subtitles (spec §17, roadmap C-17.3, WEB-17.P1): SRT, WebVTT and ASS/SSA read into timed lines. Kino draws them itself
// over the picture, so the timing offset, the style and fullscreen work the same for every format. ASS styling and
// positioning are dropped (the text is kept).

export interface Cue {
  start: number; // seconds
  end: number;
  text: string; // lines separated by \n
}

export type SubFormat = "srt" | "vtt" | "ass";

/** The format of a file by its name, or null when it isn't a subtitle file Kino reads. */
export function subFormatOf(name: string): SubFormat | null {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "srt" ? "srt" : ext === "vtt" ? "vtt" : ext === "ass" || ext === "ssa" ? "ass" : null;
}

/** "01:02:03,456", "01:02:03.456", "02:03.456" (VTT) or "1:02:03.45" (ASS) → seconds; NaN when it isn't a time. */
export function parseTime(t: string): number {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(t);
  if (!m) return NaN;
  const [, h, min, sec, frac] = m;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(sec) + (frac ? Number(frac) / 10 ** frac.length : 0);
}

const stripTags = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");

/** SRT and WebVTT: blocks with a "start --> end" line, then the text. */
function parseSrtVtt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i]!.split("-->");
    const start = parseTime(a ?? "");
    const end = parseTime((b ?? "").trim().split(/\s+/)[0] ?? "");
    const body = stripTags(lines.slice(i + 1).join("\n")).trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) cues.push({ start, end, text: body });
  }
  return cues;
}

/** ASS/SSA: the [Events] section's Dialogue lines, in the order its Format line gives. */
function parseAss(text: string): Cue[] {
  const cues: Cue[] = [];
  let fields: string[] | null = null;
  let inEvents = false;
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      inEvents = line.toLowerCase() === "[events]";
      continue;
    }
    if (!inEvents) continue;
    if (/^format\s*:/i.test(line)) {
      fields = line
        .slice(line.indexOf(":") + 1)
        .split(",")
        .map((f) => f.trim().toLowerCase());
      continue;
    }
    if (!/^dialogue\s*:/i.test(line) || !fields) continue;
    const parts = line.slice(line.indexOf(":") + 1).split(",");
    const textAt = fields.indexOf("text");
    const value = (name: string) => (parts[fields!.indexOf(name)] ?? "").trim();
    const start = parseTime(value("start"));
    const end = parseTime(value("end"));
    const body = parts
      .slice(textAt)
      .join(",")
      .replace(/\{[^}]*\\p[1-9][^}]*\}[\s\S]*?(\{[^}]*\\p0[^}]*\}|$)/g, "") // vector drawings ({\p1} … {\p0}): no text
      .replace(/\{[^}]*\}/g, "") // override tags
      .replace(/\\N/gi, "\n")
      .replace(/\\h/g, " ")
      .trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && body) cues.push({ start, end, text: body });
  }
  return cues;
}

/**
 * A subtitle file's bytes as text: UTF-8 or UTF-16 by their byte-order mark, else UTF-8 when the bytes are valid UTF-8,
 * else Windows-1252 (older SRT files from Western Europe and America). Other code pages come out wrong.
 */
export function decodeSubtitles(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes); // a UTF-8 BOM is dropped by the decoder
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Reads a subtitle file. Cues come out sorted by start time. */
export function parseSubtitles(text: string, format: SubFormat): Cue[] {
  const cues = format === "ass" ? parseAss(text) : parseSrtVtt(text.replace(/^\uFEFF/, ""));
  return cues.sort((a, b) => a.start - b.start);
}

/** The lines showing at a time, with the viewer's offset (positive = later). */
export function cuesAt(cues: Cue[], seconds: number, offsetSeconds = 0): Cue[] {
  const t = seconds - offsetSeconds;
  return cues.filter((c) => c.start <= t && t < c.end);
}

/** A subtitle file named after a video ("Film.mkv" → "Film.srt", "Film.en.srt"), C-17.2. */
export function matchesVideo(subName: string, videoName: string): boolean {
  const base = (n: string) => n.replace(/\.[^.]+$/, "").toLowerCase();
  const sub = base(subName);
  const video = base(videoName);
  return sub === video || sub.replace(/\.[a-z]{2,3}(-[a-z]{2})?$/, "") === video;
}
