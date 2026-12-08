// YouTube items through the official IFrame Player API (spec §13.6, §14.13; roadmap C-14.5, WEB-14.P1), as a Playback
// for the sync engine. YouTube's own controls are hidden; Kino's controls drive it. Rate correction is off for YouTube
// (YOUTUBE_SETTINGS): it only has coarse speeds, so drift is closed with seeks.
import { diag } from "../core/diag";
import type { Playback } from "../core/sync";

// YT.PlayerState
const UNSTARTED = -1,
  ENDED = 0,
  PLAYING = 1,
  PAUSED = 2,
  BUFFERING = 3,
  CUED = 5;

/* eslint-disable @typescript-eslint/no-explicit-any */
type YTPlayer = any;
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<any> | null = null;

/** Loads https://www.youtube.com/iframe_api once. */
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  api ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => {
      api = null;
      reject(new Error("The YouTube player couldn't be loaded (blocked on this network?)."));
    };
    document.head.append(s);
  });
  return api;
}

/** How long a YouTube error waits for the video to get ready anyway before it counts (see onPlayerError). */
export const ERROR_GRACE_MS = 2000;

/** The explanation for an IFrame API error code (C-14.10). */
export function youTubeProblem(code: number): string {
  if (code === 101 || code === 150) return "The owner doesn't allow this video to be played outside YouTube.";
  if (code === 100) return "This video is private or was removed.";
  if (code === 2) return "This YouTube link isn't valid.";
  return `YouTube couldn't play this video (error ${code}).`;
}

export class YouTubePlayback implements Playback {
  /** Mounted by the screen view over the video area; it never takes the mouse (Kino's clicks and keys apply). */
  readonly element: HTMLDivElement;
  private frameHost: HTMLDivElement;
  private player: YTPlayer = null;
  private pending: YTPlayer = null;
  private init: Promise<void> | null = null;
  private disposed = false;
  private poll: ReturnType<typeof setInterval> | null = null;
  private state = UNSTARTED;
  private time = 0;
  private timeAt = 0;
  private duration = 0;
  private wantPlaying = false;
  private blockedTimer: ReturnType<typeof setTimeout> | null = null;
  /** The cued or playing video's id, once YouTube accepted it. */
  videoId: string | null = null;
  /** YouTube's own controls shown (its gear sets the quality and captions): the frame then takes the mouse. */
  nativeControls = false;
  private requested: string | null = null;
  /**
   * Between cueVideoById and YouTube accepting the video: seeks and play wait (YouTube answers a seek or play sent in
   * that gap with error 2, "invalid parameter", and then plays anyway). The last seek is kept and sent once it's cued.
   */
  private cueing = false;
  private pendingSeek: number | null = null;
  /** An error waits ERROR_GRACE_MS: if the same video gets ready meanwhile, YouTube recovered and it's dropped. */
  private errorTimer: ReturnType<typeof setTimeout> | null = null;

  onReady: ((videoId: string) => void) | null = null;
  onEnded: ((videoId: string) => void) | null = null;
  onError: ((videoId: string, message: string) => void) | null = null;
  /** Asked to play but YouTube didn't start (the browser's autoplay rules): the UI asks for a tap. */
  onPlayBlocked: (() => void) | null = null;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "yt-box";
    this.element.hidden = true;
    this.frameHost = document.createElement("div");
    this.element.append(this.frameHost);
  }

  private ensurePlayer(): Promise<void> {
    this.init ??= loadApi().then(
      (YT) =>
        new Promise<void>((resolve) => {
          if (this.disposed) return; // left the screen while the API was loading
          // Its methods exist only once it is ready: until then it is held apart, so calls wait for load() instead.
          const made: YTPlayer = new YT.Player(this.frameHost, {
            width: "100%",
            height: "100%",
            playerVars: {
              controls: this.nativeControls ? 1 : 0,
              disablekb: 1,
              rel: 0,
              playsinline: 1,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              origin: location.origin,
            },
            events: {
              onReady: () => {
                if (this.pending !== made) return; // rebuilt or disposed meanwhile
                this.pending = null;
                this.player = made;
                resolve();
              },
              onStateChange: (e: { data: number }) => this.onState(e.data),
              onError: (e: { data: number }) => this.onPlayerError(e.data),
            },
          });
          this.pending = made;
          // Position reports; the engine reads at 250 ms and extrapolates between them.
          this.poll = setInterval(() => {
            const p = this.player;
            if (!p?.getCurrentTime) return;
            this.time = p.getCurrentTime() || 0;
            this.duration = p.getDuration() || 0;
            this.state = p.getPlayerState?.() ?? this.state;
            this.timeAt = performance.now();
            // A missed cued event (the poll sees the state anyway): finish the cue here.
            if (this.cueing && this.state === CUED && p.getVideoData?.()?.video_id === this.requested) this.onState(CUED);
          }, 200);
        }),
    );
    return this.init;
  }

  private onPlayerError(code: number) {
    const id = this.requested;
    diag.add("youtube", `error ${code} for ${id}`);
    if (!id) return;
    if (this.errorTimer) clearTimeout(this.errorTimer);
    this.errorTimer = setTimeout(() => {
      this.errorTimer = null;
      if (this.requested !== id || this.videoId === id) return; // another video by now, or it played after all
      this.cueing = false;
      this.onError?.(id, youTubeProblem(code));
    }, ERROR_GRACE_MS);
  }

  private onState(state: number) {
    this.state = state;
    this.timeAt = performance.now();
    const id = this.requested;
    if (!id) return;
    if (state === CUED || state === PLAYING || state === PAUSED) {
      if (this.errorTimer) {
        diag.add("youtube", `${id} ready after an error: ignored`);
        clearTimeout(this.errorTimer);
        this.errorTimer = null;
      }
      if (this.cueing) {
        // Accepted: now the waiting seek and play can go.
        this.cueing = false;
        if (this.pendingSeek !== null) this.player?.seekTo?.(this.pendingSeek, true);
        this.pendingSeek = null;
        if (this.wantPlaying) this.setPaused(false);
      }
      if (this.videoId !== id) {
        this.videoId = id;
        this.onReady?.(id);
      }
    }
    if (state === PLAYING && this.blockedTimer) {
      clearTimeout(this.blockedTimer);
      this.blockedTimer = null;
    }
    if (state === ENDED) this.onEnded?.(id);
  }

  /** Cues a video, paused at 0; the engine seeks and starts it. */
  async load(videoId: string) {
    this.requested = videoId;
    this.videoId = null;
    this.state = UNSTARTED;
    this.time = 0;
    this.duration = 0;
    this.wantPlaying = false;
    this.pendingSeek = null;
    this.cueing = true;
    await this.ensurePlayer();
    if (this.requested !== videoId) return;
    diag.add("youtube", `cue ${videoId}`);
    this.player.cueVideoById({ videoId, startSeconds: 0 });
  }

  stop() {
    this.requested = null;
    this.videoId = null;
    this.wantPlaying = false;
    this.cueing = false;
    this.pendingSeek = null;
    this.player?.stopVideo?.();
  }

  /** Sound follows Kino's own volume and mute (0–1, as the HTML5 element). */
  setVolume(volume: number, muted: boolean) {
    if (!this.player?.setVolume) return;
    this.player.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
    if (muted) this.player.mute();
    else this.player.unMute();
  }

  /**
   * Shows or hides YouTube's own controls. Quality can't be set from the IFrame API any more (YouTube ignores it), but its
   * gear menu can. The player is rebuilt with the same video, cued paused; the sync engine then sees it paused on a
   * playing timeline and seeks it to the shared time plus its measured seek delay, and starts it, as after any load (a
   * resume from here would land late: the timeline moves on while the new player loads).
   */
  async setNativeControls(on: boolean) {
    if (on === this.nativeControls) return;
    this.nativeControls = on;
    this.element.classList.toggle("native", on);
    if (!this.player && !this.pending) return;
    const id = this.requested;
    if (this.poll) clearInterval(this.poll);
    this.player?.destroy?.();
    this.pending?.destroy?.();
    this.player = null;
    this.pending = null;
    this.init = null;
    this.frameHost.remove();
    this.frameHost = document.createElement("div");
    this.element.append(this.frameHost);
    if (!id) return;
    await this.load(id);
  }

  /** A tap on the "Tap to start" prompt: a user gesture, so the browser lets it play. */
  playFromGesture() {
    this.player?.playVideo?.();
  }

  // ---- Playback -------------------------------------------------------------------------------

  get position(): number | null {
    if (!this.videoId || (this.state === UNSTARTED && this.duration <= 0)) return null;
    let t = this.time;
    if (this.state === PLAYING) t += (performance.now() - this.timeAt) / 1000;
    return this.duration > 0 ? Math.min(t, this.duration) : t;
  }

  get mediaDuration(): number | null {
    return this.duration > 0 ? this.duration : null;
  }

  get isPaused() {
    return this.state === PAUSED || this.state === CUED || this.state === ENDED || (this.state === UNSTARTED && !this.wantPlaying);
  }

  /** YouTube buffering, or not started although asked to play (an ad, or a click-to-play wall): C-14.7. */
  get isBuffering() {
    return this.state === BUFFERING || (this.state === UNSTARTED && this.wantPlaying);
  }

  setPaused(paused: boolean) {
    this.wantPlaying = !paused;
    if (!this.player || this.cueing) return; // sent once the video is cued
    if (paused) this.player.pauseVideo();
    else {
      this.player.playVideo();
      // Still not playing a moment later: the browser wants a gesture first.
      if (this.blockedTimer) clearTimeout(this.blockedTimer);
      this.blockedTimer = setTimeout(() => {
        this.blockedTimer = null;
        if (this.wantPlaying && this.state !== PLAYING && this.state !== BUFFERING) this.onPlayBlocked?.();
      }, 2500);
    }
  }

  seek(seconds: number) {
    this.time = Math.max(0, seconds);
    this.timeAt = performance.now();
    if (this.cueing) this.pendingSeek = this.time;
    else this.player?.seekTo?.(this.time, true);
  }

  /** YouTube has only coarse rates; the engine never bends speed for it (rate correction is off). */
  setSpeed(): void {}

  dispose() {
    this.disposed = true;
    if (this.poll) clearInterval(this.poll);
    if (this.blockedTimer) clearTimeout(this.blockedTimer);
    if (this.errorTimer) clearTimeout(this.errorTimer);
    this.player?.destroy?.();
    this.pending?.destroy?.();
    this.player = null;
    this.pending = null;
    this.init = null;
  }
}
