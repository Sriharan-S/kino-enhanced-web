// Chapters of a local file (C-12.12, wiki Reference-Player-Layout §5): marks on the seek bar and the chapter's title in
// the seek preview, as on Windows. Browsers don't expose a file's chapters, so Kino reads them itself: Matroska's
// Chapters (core/mkv.ts) and MP4's Nero `chpl` box (core/formats.ts), the one FFmpeg and most tools write.

export interface Chapter {
  /** Start, in seconds. */
  time: number;
  title: string;
}

/** The chapters worth a mark: not at the very start or end (Windows skips t ≤ 0.5 s and the end). */
export function chapterMarks(chapters: readonly Chapter[], duration: number | null): Chapter[] {
  if (!duration || duration <= 0) return [];
  return chapters.filter((c) => c.time > 0.5 && c.time < duration - 0.5);
}

/** The title of the chapter `t` falls in, or null (none, or an untitled one). */
export function chapterAt(chapters: readonly Chapter[], t: number): string | null {
  let title: string | null = null;
  for (const c of chapters) {
    if (c.time > t) break;
    title = c.title || null;
  }
  return title;
}

/** Sorted by start, with duplicates (same time) dropped. */
export function tidyChapters(list: Chapter[]): Chapter[] {
  const sorted = list.filter((c) => Number.isFinite(c.time) && c.time >= 0).sort((a, b) => a.time - b.time);
  return sorted.filter((c, i) => i === 0 || c.time !== sorted[i - 1]!.time);
}

/**
 * MP4's Nero chapter box (`chpl`, in moov/udta): version, flags, (version 1: 4 reserved bytes), a count, then per
 * chapter a 64-bit start in 100 ns units and a length-prefixed UTF-8 title.
 */
export function parseChpl(b: Uint8Array): Chapter[] {
  if (b.length < 5) return [];
  let at = 4 + (b[0] === 1 ? 4 : 0);
  const count = b[at++] ?? 0;
  const out: Chapter[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < count && at + 9 <= b.length; i++) {
    const start = dv.getUint32(at) * 2 ** 32 + dv.getUint32(at + 4);
    const len = b[at + 8]!;
    at += 9;
    if (at + len > b.length) break;
    out.push({ time: start / 1e7, title: new TextDecoder().decode(b.subarray(at, at + len)) });
    at += len;
  }
  return tidyChapters(out);
}
