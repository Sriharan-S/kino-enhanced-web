// Other tabs of this browser profile (WEB-3.P1). One profile is one device, so a second tab joining a screen takes
// the first one's seat; before that happens, ask the other tabs whether they are in a screen.
const WAIT_MS = 200;

type Message = { type: "who"; from: string } | { type: "here"; to: string; screen: string };

export class TabPresence {
  private readonly id = Math.random().toString(36).slice(2);
  private readonly channel: BroadcastChannel | null;
  private screen: string | null = null;

  constructor(profile: string) {
    this.channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(`kino.tabs.${profile}`) : null;
    if (this.channel)
      this.channel.onmessage = (e: MessageEvent<Message>) => {
        if (e.data?.type === "who" && this.screen !== null && e.data.from !== this.id)
          this.channel!.postMessage({ type: "here", to: e.data.from, screen: this.screen } satisfies Message);
      };
  }

  /** The screen this tab is in (its name), or null. */
  setScreen(name: string | null) {
    this.screen = name;
  }

  /** The name of a screen another tab of this profile is in, or null (none answered in 200 ms). */
  otherTabScreen(): Promise<string | null> {
    const ch = this.channel;
    if (!ch) return Promise.resolve(null);
    return new Promise((resolve) => {
      const listen = (e: MessageEvent<Message>) => {
        if (e.data?.type === "here" && e.data.to === this.id) done(e.data.screen);
      };
      const done = (v: string | null) => {
        clearTimeout(timer);
        ch.removeEventListener("message", listen);
        resolve(v);
      };
      const timer = setTimeout(() => done(null), WAIT_MS);
      ch.addEventListener("message", listen);
      ch.postMessage({ type: "who", from: this.id } satisfies Message);
    });
  }
}
