// Parallel /info probes and choosing the fastest theatre (C-4.2), and the lobby's refresh cadence (C-4.10), with a
// fake fetch and fake timers: nothing leaves the machine.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOBBY_REFRESH_MS, LobbyRefresher, PROBE_MAX_AGE_MS } from "../src/core/lobbyRefresh";
import { THEATRE_TIMEOUT_MS, TheatreNetwork, type TheatreEntry } from "../src/core/net";
import { PROTOCOL_VERSION } from "../src/core/protocol";

const theatre = (id: string): TheatreEntry => ({ id, name: id, url: `https://${id}.example` });

/** How a theatre answers: the delay of each /info request in turn (the last repeats), its status, or never. */
interface Plan {
  delays: number[];
  status?: string;
  http?: number;
  never?: boolean;
}

let calls: { url: string; at: number }[] = [];

function fakeFetch(plans: Record<string, Plan>) {
  const seen: Record<string, number> = {};
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const id = url.hostname.split(".")[0]!;
    const plan = plans[id]!;
    calls.push({ url: input, at: performance.now() });
    const n = (seen[id] = (seen[id] ?? 0) + 1);
    const delay = plan.delays[Math.min(n, plan.delays.length) - 1]!;
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      if (plan.never) return;
      setTimeout(() => {
        const body = plan.http
          ? { error: { code: "x", message: "theatre is down" } }
          : { id, name: id, protocol: PROTOCOL_VERSION, minProtocol: PROTOCOL_VERSION, status: plan.status ?? "ok", time: 0 };
        resolve(new Response(JSON.stringify(body), { status: plan.http ?? 200 }));
      }, delay);
    });
  });
}

beforeEach(() => {
  calls = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("parallel /info probes (C-4.2)", () => {
  it("asks every theatre at once, times only the second request, and picks the fastest", async () => {
    // a: a slow first request (DNS, TLS) but a quick second one; b: steady 80 ms; c: 30 ms but degraded.
    fakeFetch({ a: { delays: [400, 25] }, b: { delays: [80] }, c: { delays: [30], status: "degraded" } });
    const net = new TheatreNetwork([theatre("a"), theatre("b"), theatre("c")]);
    const done = net.probeAll();
    // Every theatre's first request starts before any answer: in parallel, not one after another.
    expect(calls.map((c) => [new URL(c.url).hostname, c.at])).toEqual([
      ["a.example", 0],
      ["b.example", 0],
      ["c.example", 0],
    ]);
    await vi.advanceTimersByTimeAsync(1000);
    const probes = await done;
    expect(calls.filter((c) => c.url.endsWith("/info"))).toHaveLength(6); // two each
    const rtt = Object.fromEntries(probes.map((p) => [p.theatre.id, p.rttMs]));
    expect(rtt).toEqual({ a: 25, b: 80, c: 30 }); // the warm-up request isn't counted
    // c is quickest but not usable; a is next.
    expect(TheatreNetwork.fastest(probes)?.theatre.id).toBe("a");
  });

  it("one theatre that doesn't answer times out on its own; the rest are done already", async () => {
    fakeFetch({ quick: { delays: [10] }, dead: { delays: [0], never: true } });
    const net = new TheatreNetwork([theatre("dead"), theatre("quick")]);
    let finished = false;
    const done = net.probeAll().then((p) => {
      finished = true;
      return p;
    });
    await vi.advanceTimersByTimeAsync(THEATRE_TIMEOUT_MS - 1);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const probes = await done;
    expect(finished).toBe(true);
    expect(performance.now()).toBe(THEATRE_TIMEOUT_MS); // 3 s in all, not 3 s per theatre
    expect(probes.find((p) => p.theatre.id === "dead")).toMatchObject({ info: null, rttMs: null, failure: "timed out" });
    expect(probes.find((p) => p.theatre.id === "quick")!.rttMs).toBe(10);
    expect(TheatreNetwork.fastest(probes)?.theatre.id).toBe("quick");
  });

  it("an error answer is that theatre's failure; with none usable there is no fastest", async () => {
    fakeFetch({ a: { delays: [5], http: 503 } });
    const done = new TheatreNetwork([theatre("a")]).probeAll();
    await vi.advanceTimersByTimeAsync(100);
    const probes = await done;
    expect(probes[0]).toMatchObject({ info: null, failure: "theatre is down" });
    expect(TheatreNetwork.fastest(probes)).toBeNull();
  });
});

describe("lobby refresh cadence (C-4.10)", () => {
  function setup() {
    const counts = { probe: 0, lobby: 0, probeEvents: 0, lobbyEvents: 0 };
    const later = () => new Promise<never[]>((r) => setTimeout(() => r([]), 50));
    const source = {
      probeAll: () => {
        counts.probe++;
        return later();
      },
      lobbyAll: () => {
        counts.lobby++;
        return later();
      },
    };
    const r = new LobbyRefresher(source, { probes: () => counts.probeEvents++, lobbies: () => counts.lobbyEvents++ });
    return { r, counts };
  }

  it("mount pings and fetches; then every 15 s only the lobby, and only while visible", async () => {
    const { r, counts } = setup();
    let visible = true;
    const stop = r.start(() => visible);
    expect(counts).toMatchObject({ probe: 1, lobby: 1 });
    await vi.advanceTimersByTimeAsync(LOBBY_REFRESH_MS);
    expect(counts).toMatchObject({ probe: 1, lobby: 2 });
    visible = false;
    await vi.advanceTimersByTimeAsync(LOBBY_REFRESH_MS * 2);
    expect(counts.lobby).toBe(2);
    visible = true;
    await vi.advanceTimersByTimeAsync(LOBBY_REFRESH_MS);
    expect(counts).toMatchObject({ probe: 1, lobby: 3 });
    stop();
    await vi.advanceTimersByTimeAsync(LOBBY_REFRESH_MS * 3);
    expect(counts.lobby).toBe(3);
  });

  it("Refresh pings again as well as fetching the lobby; a second press while it runs is skipped", async () => {
    const { r, counts } = setup();
    r.start(() => true);
    await vi.advanceTimersByTimeAsync(100);
    void r.refresh();
    expect(r.busy).toBe(true);
    void r.refresh(); // still running: the same requests, not new ones
    expect(counts).toMatchObject({ probe: 2, lobby: 2 });
    await vi.advanceTimersByTimeAsync(100);
    expect(r.busy).toBe(false);
    expect(counts).toMatchObject({ probeEvents: 2, lobbyEvents: 2 });
    r.stop();
  });

  it("before creating, pings again only when the last ping is a minute old", async () => {
    const { r, counts } = setup();
    r.start(() => false);
    await vi.advanceTimersByTimeAsync(100);
    expect(r.stale).toBe(false);
    await r.fresh();
    expect(counts.probe).toBe(1); // recent: the same numbers
    await vi.advanceTimersByTimeAsync(PROBE_MAX_AGE_MS);
    expect(r.stale).toBe(true);
    const p = r.fresh();
    expect(counts.probe).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    await p;
    expect(r.stale).toBe(false);
    r.stop();
  });

  it("nothing is reported after the lobby closes", async () => {
    const { r, counts } = setup();
    const stop = r.start(() => true);
    stop();
    await vi.advanceTimersByTimeAsync(100);
    expect(counts).toMatchObject({ probeEvents: 0, lobbyEvents: 0 });
  });
});
