// Watching alone (roadmap C-13.22): one file or link in the app's shared <video>, driven straight from the controls
// (no screen, no sync). It lives while the file is open, also while the lobby is shown, so the place isn't lost.
import { diag } from "../core/diag";
import { fileProblemOf } from "../core/formats";
import { SAVE_EVERY_MS, savePosition } from "../core/resume";
import { type SoloSource, soloKey, soloResume, soloTitle } from "../core/solo";
import type { SubChoice } from "../ui/Subtitles";
import { fileProblem, linkProblem, probeLink } from "./controller";
import type { PlaybackSwitch } from "./switch";

export class SoloPlayer {
  readonly title: string;
  /** Resume and picture settings key; a file's is known once its length is. */
  key: string | null;
  /** Why it can't play here, if it can't. */
  error: string | null = null;
  /** What this browser can't do with the file (C-15.3), until dismissed. */
  formatProblem: string | null = null;
  /** The resume position just applied, for the view's notice; taken once. */
  private resumed: number | null = null;
  /** The subtitles shown (C-17.9): kept with the file, like Windows keys them by the file when alone. */
  subChoice: SubChoice = { kind: "off" };
  /** Was it playing when the lobby was shown: it plays on when the player comes back. */
  private wasPlaying = false;
  private objectUrl: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private disposed = false;
  onChange: () => void = () => {};

  constructor(
    readonly source: SoloSource,
    private readonly playback: PlaybackSwitch,
    /** A subtitle file that came with the video, named after it (C-17.2). */
    readonly nearbySub: File | null = null,
  ) {
    this.title = soloTitle(source);
    this.key = source.kind === "url" ? soloKey(source, null) : null;
  }

  get video() {
    return this.playback.video;
  }

  /**
   * The player is shown (its <video> is on the page): the first time it loads and plays at once (Windows unpauses at
   * once too; a refused play() shows "Click to start"); after the lobby it plays on if it was playing.
   */
  show() {
    if (this.disposed) return;
    if (this.started) {
      if (this.wasPlaying) this.playback.html5.setPaused(false);
      this.wasPlaying = false;
      return;
    }
    this.started = true;
    const p = this.playback;
    p.use(false); // a screen may have left the YouTube player in front
    const v = p.video;
    v.playbackRate = 1; // a screen's sync may have left it a little off
    v.addEventListener("loadedmetadata", this.onLoaded);
    v.addEventListener("error", this.onError);
    if (this.source.kind === "file") {
      this.objectUrl = URL.createObjectURL(this.source.file);
      v.src = this.objectUrl;
      void fileProblemOf(this.source.file).then((problem) => {
        if (this.disposed || !problem) return;
        diag.add("media", `format: ${problem}`);
        this.formatProblem = problem;
        this.onChange();
      });
    } else v.src = this.source.url;
    diag.add("media", `alone: open ${this.source.kind}`);
    v.load();
    p.html5.setPaused(false);
    this.timer = setInterval(this.save, SAVE_EVERY_MS);
  }

  /** The resume notice to show, once. */
  takeResumed(): number | null {
    const r = this.resumed;
    this.resumed = null;
    return r;
  }

  toggle() {
    this.playback.html5.setPaused(!this.video.paused);
  }

  /** Seeks within the file (0 to its length). */
  seek(seconds: number) {
    const d = this.playback.mediaDuration;
    if (!this.playback.hasMedia) return;
    this.video.currentTime = Math.max(0, d === null ? seconds : Math.min(seconds, d));
  }

  /** The lobby is shown: pause (the <video> leaves the page anyway), and remember whether it was playing. */
  park() {
    if (this.disposed) return;
    this.wasPlaying = !this.video.paused;
    this.save();
    this.video.pause();
  }

  dismissFormatProblem() {
    this.formatProblem = null;
    this.onChange();
  }

  /** Closed, replaced by another file, or handed to a screen: the <video> is emptied. */
  dispose() {
    if (this.disposed) return;
    this.save();
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    const v = this.video;
    v.removeEventListener("loadedmetadata", this.onLoaded);
    v.removeEventListener("error", this.onError);
    v.pause();
    v.removeAttribute("src");
    v.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }

  /** Every 5 s while playing (C-13.21), the same rules as in a screen. */
  private save = () => {
    const v = this.video;
    if (this.key === null || v.paused || !this.playback.hasMedia) return;
    savePosition(this.key, v.currentTime, this.playback.mediaDuration);
  };

  /** Ready: the key is known, and a saved position is applied (Windows MainWindow.Player.cs:46-56). */
  private onLoaded = () => {
    const d = this.playback.mediaDuration;
    this.key = soloKey(this.source, d);
    const at = soloResume(this.key, d);
    diag.add("media", `alone: loaded duration=${d}${at !== null ? `, resume at ${at}` : ""}`);
    if (at !== null) {
      this.video.currentTime = at;
      this.resumed = at;
    }
    this.onChange();
  };

  private onError = () => {
    const v = this.video;
    if (!v.getAttribute("src")) return;
    const code = v.error?.code ?? null;
    diag.add("media", `alone: error code=${code} ${v.error?.message ?? ""}`);
    if (this.source.kind === "file") this.error = this.formatProblem ?? fileProblem(code);
    else {
      this.error = linkProblem(code);
      const url = this.source.url;
      void probeLink(url).then((reason) => {
        if (!reason || this.disposed) return;
        this.error = reason;
        this.onChange();
      });
    }
    this.onChange();
  };
}
