// Watching alone (spec §13.7, roadmap C-13.22): a file or link played on this device without joining a screen, with
// the local options and resume. Port of the solo path of the Windows app (MainWindow.xaml.cs, OpenMedia).
import { linkFallbackName } from "./link";
import { isMediaFile, naturalCompare, youTubeId } from "./media";
import { END_MARGIN_S, type KeyValue, resumePosition } from "./resume";
import type { Shortcut } from "./shortcuts";
import { matchesVideo, subFormatOf } from "./subs";

/** What plays alone: a file from this device, or a direct link. */
export type SoloSource = { kind: "file"; file: File } | { kind: "url"; url: string };

/**
 * The top bar's title: the file name, or for a link the end of its path (else its host) until its server names the
 * file (`/api/link`, spec §13.4).
 */
export function soloTitle(src: SoloSource): string {
  return src.kind === "file" ? src.file.name : linkFallbackName(src.url);
}

/**
 * What resume positions and picture settings are kept under: the same key as a screen item's (`mediaKey`), so a file
 * resumes where it was left in a screen too. A file's key needs its length (null: unknown), so it is known once loaded.
 */
export function soloKey(src: SoloSource, duration: number | null): string {
  return src.kind === "file" ? `${src.file.name}|${duration === null ? "" : Math.round(duration)}` : src.url;
}

/** Shown when a YouTube link is given to "Play a link". */
export const YOUTUBE_ALONE = "YouTube videos play only in a screen. Create one; it can be just you.";

/**
 * A link typed into "Play a link": a full http or https address, written the way the screen's link dialog writes it
 * (so it resumes under the same key). Null while it isn't one yet; YouTube is refused with a reason.
 */
export function soloLink(text: string): { url: string } | { error: string } | null {
  const t = text.trim();
  if (!t) return null;
  if (youTubeId(t)) return { error: YOUTUBE_ALONE };
  if (!/^https?:\/\/\S+$/i.test(t)) return null;
  try {
    return { url: new URL(t).toString() };
  } catch {
    return null;
  }
}

/** Video or audio, by extension or by the type the browser gives (the same test as adding to a playlist). */
const isMedia = (f: File) => isMediaFile(f.name) || f.type.startsWith("video/") || f.type.startsWith("audio/");

/**
 * What a pick or a drop plays alone: the first video or audio file in natural order, and a subtitle file named after
 * it if one came with it (C-17.2). Null when there is no video or audio file.
 */
export function soloPick(files: File[]): { file: File; subtitle: File | null } | null {
  const media = files.filter(isMedia).sort((a, b) => naturalCompare(a.name, b.name));
  const file = media[0];
  if (!file) return null;
  return { file, subtitle: files.find((f) => subFormatOf(f.name) && matchesVideo(f.name, file.name)) ?? null };
}

/** Where a file or link opened alone starts: its saved position (C-13.21), unless that is within the end margin. */
export function soloResume(key: string, duration: number | null, kv?: KeyValue): number | null {
  const pos = resumePosition(key, kv);
  if (pos === null) return null;
  return duration !== null && duration > 0 && pos >= duration - END_MARGIN_S ? null : pos;
}

/** The notice when a saved position is applied, as on Windows. `at` is the position as m:ss (or h:mm:ss). */
export const resumedNotice = (at: string) => `Resumed at ${at} · Home restarts`;

/**
 * Creating or joining a screen while something plays alone (Windows MainWindow.xaml.cs:227-230): a file is offered
 * with "open now", and added only when the screen's playlist is empty (adding also needs `playlist.add`), so in a new
 * screen it becomes the first item; otherwise it is only matched as your copy. A link is not carried.
 */
export function carryIntoScreen(
  src: SoloSource | null,
  playlistLength: number,
): { file: File; addToPlaylist: boolean; openNow: true } | null {
  return src?.kind === "file" ? { file: src.file, addToPlaylist: playlistLength === 0, openNow: true } : null;
}

/** Which keyboard shortcuts act alone: all but next and previous, as there is no playlist. */
export function soloShortcut(s: Shortcut): boolean {
  return s.action !== "next" && s.action !== "previous";
}
