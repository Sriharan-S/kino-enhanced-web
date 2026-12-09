// When to rewrap a Matroska file as fragmented MP4 for Media Source Extensions (C-15.4), and which tracks to take.
// Pure: the browser's answers come in as `supports`, so it is unit tested.
import { type Mp4Track, mp4TrackFor } from "./fmp4";
import type { MkvHeader, MkvTrack } from "./mkv";

export interface RemuxBrowser {
  /** MediaSource.isTypeSupported (or canPlayType) for a MIME type with codecs. */
  supports(type: string): boolean;
  /** Chromium opens Matroska in <video> itself. */
  chromium: boolean;
  /** MSE is there at all (MediaSource or Safari's ManagedMediaSource). */
  mse: boolean;
}

export interface RemuxTrack {
  track: MkvTrack;
  mp4: Mp4Track;
}

export interface RemuxPlan {
  video: RemuxTrack | null;
  audio: RemuxTrack | null;
  /** Why: the browser can't open the container; its first audio track can't play here but another can; or asked. */
  why: "container" | "audio" | "forced";
  /** Audio tracks that are in the file but can't play here (named in the warning when none can). */
  unplayableAudio: MkvTrack[];
}

/** Other names browsers know MP3-in-MP4 by. */
const MP3_NAMES = ["mp3", "mp4a.6B", "mp4a.69", "mp4a.6b"];

/** The track's MP4 form with a MIME type this browser takes, or null. */
export function playableAs(t: MkvTrack, b: Pick<RemuxBrowser, "supports">): Mp4Track | null {
  const mp4 = mp4TrackFor(t);
  if (!mp4) return null;
  if (b.supports(mp4.mime)) return mp4;
  if (t.codecId === "A_MPEG/L3")
    for (const name of MP3_NAMES) {
      const mime = `audio/mp4; codecs="${name}"`;
      if (b.supports(mime)) return { ...mp4, mime };
    }
  return null;
}

/** Audio tracks in the order a player picks them: the default one first, then file order. */
const byPreference = (tracks: MkvTrack[]) => [...tracks].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

/**
 * The plan for a Matroska file, or null to leave it to the browser (it plays it itself, or nothing would play).
 * `audioTrack`: the viewer's pick (a track number), else the default.
 */
export function planRemux(h: MkvHeader, b: RemuxBrowser, opts: { force?: boolean; audioTrack?: number } = {}): RemuxPlan | null {
  if (!b.mse) return null;
  const videos = h.tracks.filter((t) => t.kind === "video" && t.enabled);
  const audios = h.tracks.filter((t) => t.kind === "audio" && t.enabled);
  const v = videos[0];
  const video = v ? playableAs(v, b) : null;
  if (v && !video) return null; // the picture can't be rewrapped (or decoded here): nothing gained
  let audio: RemuxTrack | null = null;
  const unplayableAudio: MkvTrack[] = [];
  const picked = opts.audioTrack !== undefined ? audios.filter((t) => t.number === opts.audioTrack) : [];
  for (const t of [...picked, ...byPreference(audios)]) {
    const mp4 = playableAs(t, b);
    if (mp4 && !audio) audio = { track: t, mp4 };
    else if (!mp4 && !unplayableAudio.includes(t)) unplayableAudio.push(t);
  }
  if (!video && !audio) return null;
  const plan = (why: RemuxPlan["why"]): RemuxPlan => ({ video: v && video ? { track: v, mp4: video } : null, audio, why, unplayableAudio });
  const webm = h.docType === "webm";
  const native = b.chromium || b.supports("video/x-matroska") || (webm && b.supports('video/webm; codecs="vp9,opus"'));
  if (!native) return plan("container");
  if (opts.force) return plan("forced");
  // The browser opens it, but plays only the first audio track: rewrap when that one can't play and another can, or
  // when the viewer picked another.
  const first = audios[0];
  const firstPlays = !first || !!playableAs(first, b) || nativeAudio(first, b);
  if (audio && audio.track !== first && (!firstPlays || picked.length > 0)) return plan("audio");
  return null;
}

/** Codecs Chromium's own Matroska reader plays that MP4 rewrapping doesn't cover (Vorbis, FLAC, Opus in WebM). */
function nativeAudio(t: MkvTrack, b: Pick<RemuxBrowser, "supports">): boolean {
  if (t.codecId === "A_VORBIS") return b.supports('audio/webm; codecs="vorbis"');
  if (t.codecId === "A_OPUS") return b.supports('audio/webm; codecs="opus"');
  if (t.codecId === "A_FLAC") return b.supports('audio/mp4; codecs="flac"');
  // Dolby and DTS: where the platform decodes them (Edge on some PCs), the browser's own reader plays them.
  if (t.codecId === "A_AC3") return b.supports('audio/mp4; codecs="ac-3"');
  if (t.codecId === "A_EAC3") return b.supports('audio/mp4; codecs="ec-3"');
  if (t.codecId.startsWith("A_DTS")) return b.supports('audio/mp4; codecs="dtsc"');
  return false;
}
