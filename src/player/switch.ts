// What the sync engine drives: the HTML5 <video> for files and links, or the YouTube player while a YouTube item is
// current (like the Windows app's PlaybackSwitch). It keeps the <video> element for the UI (volume, mute, events).
import type { Playback } from "../core/sync";
import type { Html5Playback } from "./html5";
import type { YouTubePlayback } from "./youtube";

export class PlaybackSwitch implements Playback {
  private current: Playback;

  constructor(
    readonly html5: Html5Playback,
    readonly youtube: YouTubePlayback,
  ) {
    this.current = html5;
  }

  /** True while YouTube is the active player. */
  get usingYouTube() {
    return this.current === this.youtube;
  }

  use(youTube: boolean) {
    const next: Playback = youTube ? this.youtube : this.html5;
    if (next === this.current) return;
    this.current.setPaused(true); // the other one stops making sound
    this.current = next;
    this.html5.video.hidden = youTube;
    this.youtube.element.hidden = !youTube;
    if (!youTube) this.youtube.stop();
  }

  /** The <video> element, for the UI's volume, mute and events. */
  get video() {
    return this.html5.video;
  }

  /** The HTML5 element has a file loaded (the controller's own load logic). */
  get hasMedia() {
    return this.html5.hasMedia;
  }

  set onPlayBlocked(f: (() => void) | null) {
    this.html5.onPlayBlocked = f;
    this.youtube.onPlayBlocked = f;
  }

  get position() {
    return this.current.position;
  }
  get mediaDuration() {
    return this.current.mediaDuration;
  }
  get isPaused() {
    return this.current.isPaused;
  }
  get isBuffering() {
    return this.current.isBuffering;
  }
  setPaused(paused: boolean) {
    this.current.setPaused(paused);
  }
  seek(seconds: number) {
    this.current.seek(seconds);
  }
  setSpeed(speed: number) {
    this.current.setSpeed(speed);
  }
}
