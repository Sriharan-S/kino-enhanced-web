// When the lobby asks the theatres again (wiki Reference-Lobby-and-Screens §3.3, C-4.10): pure timing, so it is unit
// tested with fake timers. Mount and the Refresh button: probe (ping) and lobby, in parallel; every 15 s while the page
// is visible: lobby only; before creating a screen: probe again if the last probe is older than 60 s. A refresh that
// is asked for while the same kind is running is skipped (it would only repeat the same requests).
import type { TheatreLobby, TheatreProbe } from "./net";

/** Lobby auto-refresh while the page is visible. */
export const LOBBY_REFRESH_MS = 15_000;
/** Probes older than this are taken again before creating a screen (as Windows). */
export const PROBE_MAX_AGE_MS = 60_000;

export interface LobbySource {
  probeAll(): Promise<TheatreProbe[]>;
  lobbyAll(): Promise<TheatreLobby[]>;
}

export interface LobbyRefreshEvents {
  probes(p: TheatreProbe[]): void;
  lobbies(l: TheatreLobby[]): void;
}

export class LobbyRefresher {
  private probing: Promise<TheatreProbe[]> | null = null;
  private fetching: Promise<TheatreLobby[]> | null = null;
  private probedAt: number | null = null;
  private last: TheatreProbe[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(
    private readonly net: LobbySource,
    private readonly on: LobbyRefreshEvents,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Mount: probe and lobby now, then the lobby every 15 s while `visible()`. */
  start(visible: () => boolean = () => document.visibilityState === "visible"): () => void {
    void this.refresh();
    this.timer = setInterval(() => visible() && void this.lobby(), LOBBY_REFRESH_MS);
    return () => this.stop();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The Refresh button (and mount): ping every theatre and fetch every lobby, in parallel. */
  refresh(): Promise<void> {
    return Promise.all([this.probe(), this.lobby()]).then(() => undefined);
  }

  /** Whether a probe or lobby request is running (the Refresh button shows it). */
  get busy(): boolean {
    return !!this.probing || !!this.fetching;
  }

  /** Probes for creating a screen: the last ones if under 60 s old, else new ones (C-4.10). */
  fresh(): Promise<TheatreProbe[]> {
    if (this.probing) return this.probing;
    if (this.probedAt !== null && this.now() - this.probedAt < PROBE_MAX_AGE_MS) return Promise.resolve(this.last);
    return this.probe();
  }

  /** Whether the last probes are older than 60 s (or there are none yet). */
  get stale(): boolean {
    return this.probedAt === null || this.now() - this.probedAt >= PROBE_MAX_AGE_MS;
  }

  probe(): Promise<TheatreProbe[]> {
    if (this.probing) return this.probing;
    const run = this.net.probeAll().then((p) => {
      this.probing = null;
      this.probedAt = this.now();
      this.last = p;
      if (!this.stopped) this.on.probes(p);
      return p;
    });
    this.probing = run;
    return run;
  }

  lobby(): Promise<TheatreLobby[]> {
    if (this.fetching) return this.fetching;
    const run = this.net.lobbyAll().then((l) => {
      this.fetching = null;
      if (!this.stopped) this.on.lobbies(l);
      return l;
    });
    this.fetching = run;
    return run;
  }
}
