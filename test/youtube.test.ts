// The YouTube adapter against a stand-in for the IFrame API: what it sends YouTube, and when (C-14.5, C-14.10).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_GRACE_MS, YouTubePlayback } from "../src/player/youtube";

type Events = { onReady: () => void; onStateChange: (e: { data: number }) => void; onError: (e: { data: number }) => void };

class FakePlayer {
  static made: FakePlayer[] = [];
  calls: [string, unknown[]][] = [];
  state = -1;
  videoId: string | null = null;
  events: Events;
  playerVars: Record<string, unknown>;
  constructor(_el: unknown, opts: { events: Events; playerVars: Record<string, unknown> }) {
    this.events = opts.events;
    this.playerVars = opts.playerVars;
    FakePlayer.made.push(this);
  }
  private call(name: string, args: unknown[]) {
    this.calls.push([name, args]);
  }
  cueVideoById(o: { videoId: string }) {
    this.videoId = o.videoId;
    this.call("cueVideoById", [o]);
  }
  seekTo(...a: unknown[]) {
    this.call("seekTo", a);
  }
  playVideo() {
    this.call("playVideo", []);
  }
  pauseVideo() {
    this.call("pauseVideo", []);
  }
  stopVideo() {}
  destroy() {
    this.call("destroy", []);
  }
  getCurrentTime() {
    return 0;
  }
  getDuration() {
    return 600;
  }
  getPlayerState() {
    return this.state;
  }
  getVideoData() {
    return { video_id: this.videoId };
  }
  setState(s: number) {
    this.state = s;
    this.events.onStateChange({ data: s });
  }
  names() {
    return this.calls.map((c) => c[0]);
  }
}

const element = () => ({ className: "", hidden: false, classList: { toggle() {} }, append() {}, remove() {} });
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** A player with `id` loaded and cued, as after the controller's first load. */
async function loaded(id = "aqz-KE-bpKQ") {
  const yt = new YouTubePlayback();
  const p = yt.load(id);
  await flush();
  const player = FakePlayer.made.at(-1)!;
  player.events.onReady();
  await p;
  player.setState(5);
  return { yt, player };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakePlayer.made = [];
  vi.stubGlobal("window", { YT: { Player: FakePlayer } });
  vi.stubGlobal("document", { createElement: element });
  vi.stubGlobal("location", { origin: "https://app.kino.sriharan.me" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("YouTubePlayback", () => {
  it("holds a seek and play sent while the video is being cued, and sends them once it's cued", async () => {
    const yt = new YouTubePlayback();
    const p = yt.load("abc12345678");
    await flush();
    const player = FakePlayer.made[0]!;
    player.events.onReady();
    await p;
    yt.seek(30);
    yt.setPaused(false);
    expect(player.names()).toEqual(["cueVideoById"]); // nothing else before YouTube accepts the video
    player.setState(5);
    expect(player.names()).toEqual(["cueVideoById", "seekTo", "playVideo"]);
    expect(player.calls[1]![1]).toEqual([30, true]);
  });

  it("turning on YouTube's controls rebuilds the player, cues the video paused and leaves the resume to the engine (the quality-menu bug)", async () => {
    const { yt, player } = await loaded();
    yt.setPaused(false);
    player.setState(1);
    const onError = vi.fn();
    yt.onError = onError;
    const done = yt.setNativeControls(true);
    await flush();
    const rebuilt = FakePlayer.made[1]!;
    expect(rebuilt.playerVars.controls).toBe(1);
    expect(yt.position).toBeNull(); // the engine waits while it loads
    rebuilt.events.onReady();
    await done;
    // Before: cueVideoById, seekTo and playVideo at once; YouTube answered with error 2 and Kino said the link was invalid.
    expect(rebuilt.names()).toEqual(["cueVideoById"]);
    rebuilt.setState(5);
    expect(rebuilt.names()).toEqual(["cueVideoById"]);
    // Cued and paused at 0: the engine's "should be playing but isn't" step seeks to the shared time and starts it.
    expect(yt.isPaused).toBe(true);
    expect(yt.position).toBe(0);
    yt.seek(95);
    yt.setPaused(false);
    expect(rebuilt.names()).toEqual(["cueVideoById", "seekTo", "playVideo"]);
    vi.advanceTimersByTime(ERROR_GRACE_MS + 100);
    expect(onError).not.toHaveBeenCalled();
  });

  it("drops an error when the same video gets ready within the grace time", async () => {
    const yt = new YouTubePlayback();
    const onError = vi.fn();
    yt.onError = onError;
    const p = yt.load("abc12345678");
    await flush();
    const player = FakePlayer.made[0]!;
    player.events.onReady();
    await p;
    player.events.onError({ data: 2 });
    vi.advanceTimersByTime(500);
    player.setState(5);
    vi.advanceTimersByTime(ERROR_GRACE_MS);
    expect(onError).not.toHaveBeenCalled();
    expect(yt.videoId).toBe("abc12345678");
  });

  it("reports an error that holds, with its explanation", async () => {
    const yt = new YouTubePlayback();
    const onError = vi.fn();
    yt.onError = onError;
    const p = yt.load("abc12345678");
    await flush();
    const player = FakePlayer.made[0]!;
    player.events.onReady();
    await p;
    player.events.onError({ data: 150 });
    vi.advanceTimersByTime(ERROR_GRACE_MS - 100);
    expect(onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onError).toHaveBeenCalledWith("abc12345678", "The owner doesn't allow this video to be played outside YouTube.");
  });

  it("seeks and plays at once when nothing is being cued", async () => {
    const { yt, player } = await loaded();
    yt.seek(12);
    yt.setPaused(false);
    expect(player.names().slice(1)).toEqual(["seekTo", "playVideo"]);
  });
});
