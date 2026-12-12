// Which file plays for the screen's current item (spec §13): this viewer's own copies, matched to playlist items by
// duration then name, and loading the right one into the <video>. Port of MainWindow.Playlist.cs.
import { diag, markKinoAction } from "../core/diag";
import {
  alreadyOnPlaylist,
  autoMap,
  compare,
  isMediaFile,
  type LocalFile,
  type MatchKind,
  naturalCompare,
  probeDuration,
  youTubeId,
} from "../core/media";
import { type Item, Permissions } from "../core/protocol";
import type { ScreenSession } from "../core/session";
import { type FileInspection, inspectFile, thisBrowser } from "../core/formats";
import type { MkvHeader } from "../core/mkv";
import type { Chapter } from "../core/chapters";

const NO_CHAPTERS: Chapter[] = [];
import { matchesVideo, subFormatOf } from "../core/subs";
import { DEFAULT_SETTINGS, YOUTUBE_SETTINGS } from "../core/sync";
import { forceRemux, type LocalFeed, openLocal } from "./remux";
import type { PlaybackSwitch } from "./switch";
import { dropCors, openLink, type PreparedLink, prepareLink, probeLink } from "./links";

export const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

const TRY_ELSEWHERE = "Try Chrome or Edge, an MP4/WebM copy, or Kino for Windows.";

/** Why a local file didn't play, from the <video> error code. */
export function fileProblem(code: number | null): string {
  if (code === 4) return `This browser can't play this file (format or codec not supported). ${TRY_ELSEWHERE}`;
  if (code === 3) return `This file couldn't be decoded in this browser (damaged, or a codec it doesn't support). ${TRY_ELSEWHERE}`;
  return "The video couldn't be loaded.";
}

/**
 * Why a link didn't play. The browser reports a refused or missing link (403, 404, a web page instead of a video) the
 * same way as an unsupported format, so the message names both; `probeLink` narrows it down when it can.
 */
export function linkProblem(code: number | null): string {
  if (code === 2) return "The link stopped loading (network error). Check the connection and try again.";
  if (code === 3) return `This video couldn't be decoded in this browser. ${TRY_ELSEWHERE}`;
  return (
    "This link didn't play here. The server may refuse it (private, expired, or blocked on your network), it may be a " +
    "web page rather than a video file, or the format isn't supported in this browser."
  );
}

export { probeLink } from "./links";

export class MediaController {
  private candidates: LocalFile[] = [];
  /** Subtitle files offered with videos (a folder, a drop): one named after an item's file is shown for it (C-17.2). */
  private subtitleFiles: File[] = [];
  private manual = new Map<string, LocalFile>();
  mapping = new Map<string, LocalFile>();
  private loadedSource: string | null = null;
  private loadingSource: string | null = null;
  private loadingItemId: string | null = null;
  /** What the <video> plays now: a blob URL, or a MediaSource rewrapping an MKV (C-15.4). */
  private feed: LocalFeed | null = null;
  /** Each file's header and rewrap plan, by file key. */
  private inspections = new Map<string, FileInspection>();
  private failed: { source: string; message: string } | null = null;
  /** Links asked about and read before loading (links.ts), by URL; the one being asked about now. */
  private links = new Map<string, PreparedLink>();
  private preparing: string | null = null;
  /** The YouTube item this client has already reported as ended. */
  private endedSent: string | null = null;
  private unsubscribe: (() => void)[] = [];
  /** Shown in the UI while files are being read, or when an item can't play here. */
  notice: string | null = null;
  error: string | null = null;
  /** Why files just added or chosen may not play in this browser (C-15.3); stays until dismissed. */
  formatWarning: string | null = null;
  private formatWarningKeys: string[] = [];
  /** What each file read so far can't do here, by file key (null: it should play). */
  private formatProblems = new Map<string, string | null>();
  private dismissedFormat = new Set<string>();
  onChange: () => void = () => {};

  constructor(
    private readonly session: ScreenSession,
    private readonly playback: PlaybackSwitch,
  ) {
    session.engine.requireLoadedItem = true; // never drive the wrong file while the right one loads
    this.unsubscribe.push(
      session.changed.on(() => this.remap()),
      session.itemChanged.on(() => this.remap()),
    );
    const v = playback.video;
    v.addEventListener("loadedmetadata", this.onLoaded);
    v.addEventListener("error", this.onError);
    const yt = playback.youtube;
    yt.onReady = (id) => this.onYouTubeReady(id);
    yt.onEnded = (id) => this.onYouTubeEnded(id);
    yt.onError = (id, message) => this.onYouTubeError(id, message);
    this.remap();
  }

  /** The current YouTube item's video id, if it is one. */
  private currentYouTube(): { item: Item; id: string } | null {
    const item = this.session.currentItem;
    if (item?.kind !== "youtube") return null;
    const id = youTubeId(item.url ?? "");
    return id ? { item, id } : null;
  }

  private onYouTubeReady(videoId: string) {
    const cur = this.currentYouTube();
    if (!cur || cur.id !== videoId) return;
    this.loadingItemId = null;
    this.session.engine.loadedItemId = cur.item.id;
    this.onChange();
  }

  /** The screen moves on when everyone has finished a YouTube item (C-14.8). */
  private onYouTubeEnded(videoId: string) {
    const cur = this.currentYouTube();
    if (!cur || cur.id !== videoId || this.endedSent === cur.item.id) return;
    this.endedSent = cur.item.id;
    this.session.reportEnded(cur.item.id);
  }

  /** It can't play here (C-14.10): say why, show "no file" to the others, and don't hold the screen up. */
  private onYouTubeError(videoId: string, message: string) {
    const cur = this.currentYouTube();
    if (!cur || cur.id !== videoId) return;
    this.failed = { source: `youtube:${videoId}`, message };
    this.error = message;
    this.session.engine.loadedItemId = null;
    if (this.endedSent !== cur.item.id) {
      this.endedSent = cur.item.id;
      this.session.reportEnded(cur.item.id);
    }
    this.onChange();
  }

  dispose() {
    for (const u of this.unsubscribe) u();
    const v = this.playback.video;
    v.removeEventListener("loadedmetadata", this.onLoaded);
    v.removeEventListener("error", this.onError);
    v.pause();
    v.removeAttribute("src");
    v.load();
    this.feed?.dispose();
    this.feed = null;
  }

  /** The file mapped to an item, and how it compares with the host's. */
  matchFor(item: Item): { file: LocalFile; kind: MatchKind } | null {
    const f = this.mapping.get(item.id);
    return f ? { file: f, kind: compare(item, f) } : null;
  }

  get currentNeedsFile() {
    const item = this.session.currentItem;
    return !!item && item.kind === "local" && !this.mapping.has(item.id);
  }

  private remap() {
    const s = this.session;
    for (const id of [...this.manual.keys()]) if (!s.playlist.some((i) => i.id === id)) this.manual.delete(id);
    this.mapping = autoMap(s.playlist, this.candidates, this.manual);
    const cur = s.currentItem;
    const mine = cur && cur.kind === "local" ? this.mapping.get(cur.id) : undefined;
    s.fileMismatch = !!cur && !!mine && compare(cur, mine) === "mismatch";
    this.ensureCurrentLoaded();
    this.onChange();
  }

  private ensureCurrentLoaded() {
    const s = this.session;
    const item = s.currentItem;
    this.error = null;
    if (!item) {
      s.engine.loadedItemId = null;
      return;
    }
    if (item.kind === "youtube") {
      // The official YouTube player (C-14.5), driven like a video with YouTube's rules: no speed changes, seeks past
      // 1.5 s (C-14.6).
      this.playback.use(true);
      s.engine.settings = YOUTUBE_SETTINGS;
      const id = youTubeId(item.url ?? "");
      if (!id) {
        s.engine.loadedItemId = null;
        this.error = "This YouTube link isn't valid.";
        if (this.endedSent !== item.id) {
          this.endedSent = item.id;
          s.reportEnded(item.id); // never hold the screen up
        }
        return;
      }
      if (this.failed?.source === `youtube:${id}`) {
        s.engine.loadedItemId = null;
        this.error = this.failed.message;
        return;
      }
      const yt = this.playback.youtube;
      if (yt.videoId === id && this.loadingItemId !== item.id) {
        s.engine.loadedItemId = item.id;
        return;
      }
      if (this.loadingItemId === item.id) return; // on its way
      diag.add("media", `load ${item.id} (youtube ${id})`);
      this.loadingItemId = item.id;
      s.engine.loadedItemId = null;
      void yt.load(id).catch((e: Error) => this.onYouTubeError(id, e.message));
      return;
    }
    if (this.playback.usingYouTube) {
      this.playback.use(false);
      this.loadingItemId = null;
    }
    s.engine.settings = DEFAULT_SETTINGS;
    let source: string | null = null;
    let src: () => string = () => "";
    if (item.kind === "local") {
      const f = this.mapping.get(item.id);
      if (f?.file) {
        source = f.key;
        const file = f.file;
        const inspection = this.inspections.get(f.key);
        src = () => {
          this.feed?.dispose();
          this.feed = openLocal(file, this.playback.video, inspection);
          return this.feed.url;
        };
      }
    } else if (item.url) {
      const url = item.url;
      const prepared = this.links.get(url);
      if (!prepared) {
        // First ask the server about it (CORS, and what it holds), then load: see links.ts.
        s.engine.loadedItemId = null;
        if (this.preparing === url) return; // on its way
        this.preparing = url;
        this.loadingItemId = item.id;
        void prepareLink(url).then((p) => {
          this.links.set(url, p);
          const problem = p.inspection?.problem ?? null;
          this.formatProblems.set(url, problem);
          if (this.preparing !== url) return;
          this.preparing = null;
          if (this.loadingItemId === item.id) this.loadingItemId = null;
          this.ensureCurrentLoaded();
          this.onChange();
        });
        return;
      }
      source = url;
      src = () => {
        this.feed?.dispose();
        this.feed = openLink(url, this.playback.video, prepared);
        return this.feed.url;
      };
    }
    if (source === null) {
      s.engine.loadedItemId = null;
      this.loadingItemId = null;
      return; // the UI asks for their copy (NoFile zone)
    }
    if (this.failed?.source === source) {
      s.engine.loadedItemId = null;
      this.error = this.failed.message;
      return; // don't retry a file the browser can't play on every update
    }
    if (this.loadingItemId === item.id && this.loadingSource === source) return; // on its way
    if (this.loadingSource === null && this.loadedSource === source && this.playback.hasMedia) {
      s.engine.loadedItemId = item.id;
      return;
    }
    diag.add(
      "media",
      `load ${item.id} (${item.kind}) — was loaded=${this.loadedSource === source ? "same" : this.loadedSource ? "other" : "none"} ` +
        `loading=${this.loadingSource ? "yes" : "no"} hasMedia=${this.playback.hasMedia}`,
    );
    this.loadingItemId = item.id;
    this.loadingSource = source;
    s.engine.loadedItemId = null;
    const v = this.playback.video;
    markKinoAction(v);
    v.pause();
    v.src = src();
    v.load();
  }

  private onLoaded = () => {
    diag.add("media", `loaded ${this.loadingItemId ?? "?"} duration=${this.playback.mediaDuration}`);
    if (this.loadingSource !== null) {
      this.loadedSource = this.loadingSource;
      this.loadingSource = null;
    }
    const id = this.loadingItemId;
    this.loadingItemId = null;
    const cur = this.session.currentItem;
    if (id && cur?.id === id) {
      this.session.engine.loadedItemId = id;
      // A link added without a length: the host's player knows it now, so the screen can end it (C-14.3).
      const d = this.playback.mediaDuration;
      if (cur.kind === "url" && cur.duration === null && d !== null && d > 0 && this.session.isTimelineAuthority)
        this.session.setItemDuration(cur.id, Math.round(d * 1000) / 1000);
    } else this.ensureCurrentLoaded();
    this.onChange();
  };

  private onError = () => {
    const v = this.playback.video;
    if (!v.getAttribute("src")) return;
    const item = this.session.currentItem;
    const code = v.error?.code ?? null;
    diag.add("media", `error code=${code} ${v.error?.message ?? ""}`);
    const link = item?.kind === "url" ? item.url : undefined;
    // A link loaded in CORS mode that the server then refused: once more, the old way.
    if (link && this.loadingSource === link && v.crossOrigin !== null && dropCors(link)) {
      diag.add("media", "link: CORS load failed, loading it plainly");
      this.loadingSource = null;
      this.loadingItemId = null;
      this.ensureCurrentLoaded();
      return;
    }
    // A file whose codec is known to be the problem says so by name (C-15.2).
    const known = !link && this.loadingSource ? this.formatProblems.get(this.loadingSource) : null;
    const message = link ? linkProblem(code) : (known ?? fileProblem(code));
    const source = this.loadingSource;
    if (source) this.failed = { source, message };
    this.error = message;
    this.loadingSource = null;
    this.loadingItemId = null;
    this.loadedSource = null;
    this.onChange();
    if (link && source) void this.explainLink(link, source);
  };

  /** A link that won't play: ask the server why, when it lets the browser read the answer. */
  private async explainLink(url: string, source: string) {
    const reason = await probeLink(url);
    if (!reason || this.failed?.source !== source) return;
    this.failed = { source, message: reason };
    if (this.session.currentItem?.url === url) this.error = reason;
    this.onChange();
  }

  /**
   * Reads durations and offers files for matching. With `addToPlaylist` (and permission), new files are added;
   * `openNow` makes a single file the current item.
   */
  async offerFiles(files: File[], addToPlaylist: boolean, openNow = false): Promise<void> {
    const media = files.filter((f) => isMediaFile(f.name) || f.type.startsWith("video/") || f.type.startsWith("audio/"));
    const subtitles = files.filter((f) => subFormatOf(f.name));
    if (subtitles.length) {
      this.subtitleFiles = [...this.subtitleFiles.filter((x) => !subtitles.some((y) => y.name === x.name)), ...subtitles];
      if (media.length === 0) {
        this.onChange();
        return;
      }
    }
    if (media.length === 0) {
      this.error = "Those aren't video or audio files.";
      this.onChange();
      return;
    }
    media.sort((a, b) => naturalCompare(a.name, b.name));
    const offered: LocalFile[] = [];
    for (let i = 0; i < media.length; i++) {
      const f = media[i]!;
      const key = fileKey(f);
      let known = this.candidates.find((c) => c.key === key);
      if (!known) {
        this.notice = media.length > 1 ? `Reading ${i + 1} of ${media.length}: ${f.name}` : `Reading ${f.name}…`;
        this.onChange();
        known = await this.read(f, key);
      }
      offered.push(known);
    }
    this.notice = null;
    const troubled = offered.filter((f) => this.formatProblems.get(f.key));
    if (troubled.length) {
      const first = troubled[0]!;
      const why = this.formatProblems.get(first.key)!;
      this.formatWarning =
        offered.length === 1 ? why : `${troubled.length} of these files may not play in this browser. ${first.name}: ${why}`;
      this.formatWarningKeys = troubled.map((f) => f.key);
    }
    const s = this.session;
    if (addToPlaylist && s.can(Permissions.PlaylistAdd)) {
      this.mapping = autoMap(s.playlist, this.candidates, this.manual);
      const mapped = alreadyOnPlaylist(s.playlist, this.mapping); // same name: matching by length alone isn't enough
      const fresh = offered.filter((f) => !mapped.has(f.key));
      // Open now with a file that's already on the playlist plays that item instead of adding it again (C-13.10).
      const existing = openNow && offered.length === 1 && fresh.length === 0 ? this.itemFor(offered[0]!.key) : null;
      if (existing) {
        if (s.can(Permissions.PlaybackSkip) && s.currentItem?.id !== existing) s.playItem(existing);
      } else if (openNow && fresh.length === 1) s.load({ kind: "local", name: fresh[0]!.name, duration: fresh[0]!.duration });
      else
        for (let i = 0; i < fresh.length; i += 100)
          s.addToPlaylist(fresh.slice(i, i + 100).map((f) => ({ kind: "local", name: f.name, duration: f.duration })));
    }
    this.remap();
  }

  /** A subtitle file named after the file mapped to this item, if one was offered with it (C-17.2). */
  subtitleFor(item: Item): File | null {
    const f = this.mapping.get(item.id);
    return f ? (this.subtitleFiles.find((x) => matchesVideo(x.name, f.name)) ?? null) : null;
  }

  private embedded = new Map<string, { key: string; file: File; header: MkvHeader }>();

  /** The Matroska file mapped to this item, for its text subtitle tracks (C-17.4); the same object each time. */
  embeddedFor(item: Item): { key: string; file: File; header: MkvHeader } | null {
    const f = this.mapping.get(item.id);
    const header = f?.file ? this.inspections.get(f.key)?.header : null;
    if (!f?.file || !header) return null;
    let e = this.embedded.get(f.key);
    if (!e) this.embedded.set(f.key, (e = { key: f.key, file: f.file, header }));
    return e;
  }

  /** The chapters of the file mapped to this item (C-12.12); empty when none or not read yet. */
  chaptersFor(item: Item): Chapter[] {
    if (item.kind === "url") return (item.url && this.links.get(item.url)?.inspection?.chapters) || NO_CHAPTERS;
    const f = this.mapping.get(item.id);
    return (f && this.inspections.get(f.key)?.chapters) || NO_CHAPTERS;
  }

  /** The playlist item a file is mapped to, if any. */
  private itemFor(key: string): string | null {
    for (const [id, f] of this.mapping) if (f.key === key) return id;
    return null;
  }

  /** "Match my files" (C-13.14): match without adding, for anyone, and say how many local items now have a file. */
  async matchFiles(files: File[]): Promise<void> {
    await this.offerFiles(files, false);
    const local = this.session.playlist.filter((i) => i.kind === "local");
    const matched = local.filter((i) => this.matchFor(i)).length;
    this.notice = local.length === 0 ? "There are no files on the playlist to match yet." : `Matched ${matched} of ${local.length} items.`;
    this.onChange();
    const shown = this.notice;
    setTimeout(() => {
      if (this.notice === shown) {
        this.notice = null;
        this.onChange();
      }
    }, 6000);
  }

  /** Reads a file's length and what it holds, and keeps it for matching. */
  private async read(file: File, key: string): Promise<LocalFile> {
    const [probed, inspection] = await Promise.all([probeDuration(file), inspectFile(file, thisBrowser(), forceRemux())]);
    const problem = inspection.problem;
    if (problem) diag.add("media", `format: ${problem}`);
    if (inspection.plan) diag.add("media", `rewrap as MP4 (${inspection.plan.why})`);
    this.formatProblems.set(key, problem);
    this.inspections.set(key, inspection);
    // A browser that can't open the MKV has no length from it: the file's own header says (C-15.4).
    const fromHeader = inspection.header?.duration;
    const duration = probed ?? (fromHeader ? Math.round(fromHeader * 1000) / 1000 : null);
    const known = { key, name: file.name, duration, file };
    this.candidates.push(known);
    return known;
  }

  /** The current item's file can't fully play here (C-15.3), unless the viewer dismissed that. */
  get currentFormatProblem(): string | null {
    const key = this.currentKey();
    return key && !this.dismissedFormat.has(key) ? (this.formatProblems.get(key) ?? null) : null;
  }

  /** What the current item's format check is kept under: its file's key, or a link's URL. */
  private currentKey(): string | null {
    const item = this.session.currentItem;
    if (item?.kind === "local") return this.mapping.get(item.id)?.key ?? null;
    return item?.kind === "url" ? (item.url ?? null) : null;
  }

  dismissFormatWarning() {
    const key = this.currentKey();
    // The warning shown: the batch one (about the files it named), or else the current file's own.
    if (this.formatWarning) for (const k of this.formatWarningKeys) this.dismissedFormat.add(k);
    else if (key) this.dismissedFormat.add(key);
    this.formatWarning = null;
    this.formatWarningKeys = [];
    this.onChange();
  }

  /** "This is my copy": a manual pick wins over automatic matching. */
  async pickFor(itemId: string, file: File) {
    const key = fileKey(file);
    let known = this.candidates.find((c) => c.key === key);
    if (!known) {
      this.notice = `Reading ${file.name}…`;
      this.onChange();
      known = await this.read(file, key);
      this.notice = null;
    }
    this.manual.set(itemId, known);
    this.remap();
  }
}
