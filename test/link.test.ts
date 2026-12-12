// Direct links (spec §13.4): the name a link gets, the app's /api/link Worker, and what the page asks the link's server
// before loading it (a fake fetch: nothing leaves the machine).
import { describe, expect, it, vi } from "vitest";
import { withAlpha } from "../src/core/chatColors";
import { cleanLinkName, dispositionName, isPrivateHost, linkFallbackName, linkName, MAX_LINK_NAME, sizeFrom } from "../src/core/link";
import { fetchLinkMeta, httpReader, probeLinkHttp, resolveLinkName, WEB_PAGE } from "../src/player/links";
import { handleLink, LINK_TIMEOUT_MS, refuseLink } from "../worker/link";

const DRIVE = "https://drive.usercontent.google.com/download?id=abc&export=download&confirm=t";
const SPIDEY = "Spider-Man 2 (2004) 1080p 10bit BluRay 60FPS x265 HEVC [Org Hindi DVD DD 5.1 + English DD 5.1] ESub - ViiR.mkv";

describe("a link's name", () => {
  it("is cleaned: control characters out, whitespace collapsed, trimmed, at most 200 characters", () => {
    expect(cleanLinkName("  My\u0007  film\n\t2 .mkv ")).toBe("My film 2 .mkv");
    expect(cleanLinkName("x".repeat(300))).toHaveLength(MAX_LINK_NAME);
    expect(cleanLinkName(`${"x".repeat(199)}😀`)).toBe("x".repeat(199)); // never half an emoji
    expect(cleanLinkName("  \u0000 ")).toBe("");
    expect(cleanLinkName(null)).toBe("");
  });

  it("falls back to the end of the path (decoded), then the host, and is never empty", () => {
    expect(linkFallbackName("https://example.com/films/My%20Film.mp4?x=1")).toBe("My Film.mp4");
    expect(linkFallbackName(DRIVE)).toBe("download");
    expect(linkFallbackName("https://example.com/")).toBe("example.com");
    expect(linkFallbackName("https://example.com/a/%E0%A4%A")).toBe("%E0%A4%A"); // a stray % stays as written
    expect(linkFallbackName("https://example.com/%00%01/")).toBe("example.com"); // nothing left of it
    expect(linkFallbackName("not a url")).toBe("not a url");
    expect(linkFallbackName("")).toBe("Link");
  });

  it("takes the server's file name first", () => {
    expect(linkName(DRIVE, SPIDEY)).toBe(SPIDEY);
    expect(linkName(DRIVE, "  ")).toBe("download");
    expect(linkName(DRIVE, null)).toBe("download");
  });
});

describe("Content-Disposition", () => {
  it("reads filename* (RFC 5987) before filename", () => {
    expect(dispositionName(`attachment; filename="fallback.mkv"; filename*=UTF-8''Caf%C3%A9%20%E2%80%94%20Night.mkv`)).toBe(
      "Café — Night.mkv",
    );
    expect(dispositionName(`attachment; filename*=utf-8'en'%E6%98%A0%E7%94%BB.mp4; filename="x.mp4"`)).toBe("映画.mp4");
    expect(dispositionName(`attachment; filename*=iso-8859-1''Gr%FC%DFe.mkv`)).toBe("Grüße.mkv");
    // A broken extended value falls back to the plain one.
    expect(dispositionName(`attachment; filename*=UTF-8''%FF%FE; filename="ok.mkv"`)).toBe("ok.mkv");
  });

  it("reads quoted names with escapes and semicolons, and bare tokens", () => {
    expect(dispositionName(`attachment; filename="${SPIDEY}"`)).toBe(SPIDEY);
    expect(dispositionName(`attachment; filename="a \\"quoted\\" one; really.mp4"`)).toBe('a "quoted" one; really.mp4');
    expect(dispositionName("attachment; filename=plain.webm")).toBe("plain.webm");
    expect(dispositionName("inline; FILENAME=Upper.mp4")).toBe("Upper.mp4");
    expect(dispositionName("attachment; filename=My%20Clip.mp4")).toBe("My Clip.mp4");
  });

  it("drops folders and has nothing without a name", () => {
    expect(dispositionName(`attachment; filename="../../etc/clip.mp4"`)).toBe("clip.mp4");
    expect(dispositionName(`attachment; filename="C:\\\\films\\\\clip.mp4"`)).toBe("clip.mp4");
    expect(dispositionName("attachment")).toBeNull();
    expect(dispositionName(`attachment; filename=""`)).toBeNull();
    expect(dispositionName(null)).toBeNull();
  });

  it("sizes come from Content-Range, else a full answer's length", () => {
    expect(sizeFrom(206, "bytes 0-0/3853904449", "1")).toBe(3853904449);
    expect(sizeFrom(200, null, "1234")).toBe(1234);
    expect(sizeFrom(206, null, "1")).toBeNull();
    expect(sizeFrom(206, "bytes 0-0/*", "1")).toBeNull();
  });
});

function fakeCache() {
  const m = new Map<string, Response>();
  return {
    match: async (r: Request) => m.get(r.url)?.clone(),
    put: async (r: Request, res: Response) => void m.set(r.url, res),
  } as unknown as Cache;
}

const ask = (url: string, init: RequestInit = {}, app = "https://app.kino.sriharan.me") =>
  new Request(`${app}/api/link?url=${encodeURIComponent(url)}`, { headers: { "sec-fetch-site": "same-origin" }, ...init });

/** The Drive answer to a ranged GET (measured 2026-12-12), with a body that must never be passed on. */
const driveAnswer = () =>
  new Response("SECRET-BYTES", {
    status: 206,
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${SPIDEY}"`,
      "content-range": "bytes 0-0/3853904449",
      "access-control-allow-origin": "*",
      "cross-origin-resource-policy": "same-site",
    },
  });

describe("the link Worker (/api/link)", () => {
  it("asks for the first byte only and answers with the server's description, never the content", async () => {
    const f = vi.fn(async () => driveAnswer());
    const res = await handleLink(ask(DRIVE), undefined, undefined, f as unknown as typeof fetch);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("SECRET");
    expect(JSON.parse(text)).toEqual({ name: SPIDEY, type: "application/octet-stream", size: 3853904449, status: 206 });
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(new Headers(init.headers).get("range")).toBe("bytes=0-0");
  });

  it("caches the answer for 5 minutes", async () => {
    const cache = fakeCache();
    const f = vi.fn(async () => driveAnswer());
    await handleLink(ask(DRIVE), undefined, cache, f as unknown as typeof fetch);
    const again = await handleLink(ask(DRIVE), undefined, cache, f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledTimes(1);
    expect((await again.json()).name).toBe(SPIDEY);
  });

  it("is for Kino's own pages, and GET only", async () => {
    const f = vi.fn(async () => driveAnswer()) as unknown as typeof fetch;
    const cross = new Request(`https://app.kino.sriharan.me/api/link?url=${encodeURIComponent(DRIVE)}`, {
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect((await handleLink(cross, undefined, undefined, f)).status).toBe(403);
    const other = new Request(`https://app.kino.sriharan.me/api/link?url=${encodeURIComponent(DRIVE)}`, {
      headers: { origin: "https://evil.example" },
    });
    expect((await handleLink(other, undefined, undefined, f)).status).toBe(403);
    expect((await handleLink(ask(DRIVE, { method: "POST" }), undefined, undefined, f)).status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses other schemes, long links, passwords, private hosts and odd ports", async () => {
    const f = vi.fn(async () => driveAnswer()) as unknown as typeof fetch;
    for (const bad of [
      "file:///etc/passwd",
      "ftp://example.com/a.mp4",
      `https://example.com/${"a".repeat(2050)}`,
      "https://user:pw@example.com/a.mp4",
      "http://localhost/a.mp4",
      "http://127.0.0.1:8080/a.mp4",
      "http://10.1.2.3/a.mp4",
      "http://192.168.1.1/a.mp4",
      "http://[::1]/a.mp4",
      "http://169.254.169.254/latest",
      "https://example.com:8443/a.mp4",
      "",
    ])
      expect((await handleLink(ask(bad), undefined, undefined, f)).status, bad).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it("on this machine (wrangler dev, the browser test) may ask this machine", async () => {
    const f = vi.fn(async () => driveAnswer()) as unknown as typeof fetch;
    const local = new Request(`https://app.kino.sriharan.me/api/link?url=${encodeURIComponent("http://127.0.0.1:4321/clip.webm")}`, {
      headers: { "cf-connecting-ip": "127.0.0.1", "sec-fetch-site": "same-origin" },
    });
    expect((await handleLink(local, undefined, undefined, f)).status).toBe(200);
    const remote = new Request(local.url, { headers: { "cf-connecting-ip": "203.0.113.9", "sec-fetch-site": "same-origin" } });
    expect((await handleLink(remote, undefined, undefined, f)).status).toBe(400);
    expect(refuseLink("http://127.0.0.1:4321/clip.webm", true)).toBeNull();
    expect(refuseLink("http://127.0.0.1:4321/clip.webm", false)).toBe("private");
    expect(isPrivateHost("app.kino.sriharan.me")).toBe(false);
    expect(isPrivateHost("172.20.0.1")).toBe(true);
    expect(isPrivateHost("172.32.0.1")).toBe(false);
  });

  it("says upstream when the server can't be reached or is too slow", async () => {
    vi.useFakeTimers();
    try {
      const hang = ((_u: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
      const pending = handleLink(ask(DRIVE), undefined, undefined, hang);
      await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS + 10);
      expect((await pending).status).toBe(502);
    } finally {
      vi.useRealTimers();
    }
    const down = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect((await handleLink(ask(DRIVE), undefined, undefined, down)).status).toBe(502);
  });
});

/** A fake server: HEAD and GET answers by method (a function: thrown errors are a CORS refusal). */
function server(head: () => Response, get: () => Response) {
  const calls: { method: string; range: string | null }[] = [];
  const f = (async (_url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, range: new Headers(init.headers).get("range") });
    return method === "HEAD" ? head() : get();
  }) as unknown as typeof fetch;
  return { f, calls };
}
const refuse = (): Response => {
  throw new TypeError("Failed to fetch");
};
const video = (status = 206, extra: Record<string, string> = {}) => new Response(new Uint8Array(16), { status, headers: extra });

describe("asking a link's server before loading it", () => {
  it("Google Drive: HEAD says an empty web page; the ranged GET finds the video, CORS allowed", async () => {
    const { f, calls } = server(
      () => new Response(null, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-length": "0" } }),
      () => video(206, { "content-type": "application/octet-stream" }),
    );
    expect(await probeLinkHttp(DRIVE, f)).toEqual({ problem: null, cors: true, type: "application/octet-stream", size: null });
    expect(calls).toEqual([
      { method: "HEAD", range: null },
      { method: "GET", range: "bytes=0-15" },
    ]);
  });

  it("a web page only when the GET says so too", async () => {
    const html = () => new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } });
    expect((await probeLinkHttp("https://x.test/watch", server(html, html).f)).problem).toBe(WEB_PAGE);
    expect((await probeLinkHttp("https://x.test/watch", server(html, refuse).f)).problem).toBeNull();
  });

  it("asks with a GET when HEAD has no type, fails, or isn't 2xx", async () => {
    const typed = () => video(206, { "content-type": "video/mp4", "content-range": "bytes 0-15/5000" });
    const untyped = () => new Response(null, { status: 200 });
    let s = server(untyped, typed);
    expect(await probeLinkHttp("https://x.test/a", s.f)).toMatchObject({ problem: null, cors: true, type: "video/mp4", size: 5000 });
    expect(s.calls).toHaveLength(2);
    s = server(refuse, typed);
    expect((await probeLinkHttp("https://x.test/a", s.f)).cors).toBe(true);
    s = server(() => new Response(null, { status: 403 }), typed);
    expect((await probeLinkHttp("https://x.test/a", s.f)).problem).toBeNull(); // HEAD refused, GET fine
  });

  it("a plain good HEAD is enough", async () => {
    const s = server(() => new Response(null, { status: 200, headers: { "content-type": "video/webm", "content-length": "900" } }), refuse);
    expect(await probeLinkHttp("https://x.test/a.webm", s.f)).toEqual({ problem: null, cors: true, type: "video/webm", size: 900 });
    expect(s.calls).toHaveLength(1);
  });

  it("names a refusal from the GET, or from HEAD when the GET doesn't get through", async () => {
    const gone = () => new Response(null, { status: 404 });
    expect((await probeLinkHttp("https://x.test/a", server(gone, gone).f)).problem).toMatch(/^The link answered 404/);
    expect((await probeLinkHttp("https://x.test/a", server(gone, refuse).f)).problem).toMatch(/^The link answered 404/);
    expect((await probeLinkHttp("https://x.test/a", server(() => new Response(null, { status: 405 }), refuse).f)).problem).toBeNull();
  });

  it("no CORS at all: nothing to say, and the video loads the old way", async () => {
    expect(await probeLinkHttp("https://x.test/a", server(refuse, refuse).f)).toEqual({
      problem: null,
      cors: false,
      type: null,
      size: null,
    });
  });
});

describe("the name from the app's Worker", () => {
  const worker = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  it("asks /api/link with the link, and takes its name", async () => {
    const f = worker({ name: SPIDEY, type: "application/octet-stream", size: 3853904449, status: 206 });
    expect(await resolveLinkName(DRIVE, f as unknown as typeof fetch)).toBe(SPIDEY);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(`/api/link?url=${encodeURIComponent(DRIVE)}`);
  });

  it("falls back to the end of the path, then the host, when the Worker has no name or isn't there", async () => {
    expect(
      await resolveLinkName("https://x.test/films/Clip%201.mp4", worker({ name: null, type: null, size: null, status: 200 }) as never),
    ).toBe("Clip 1.mp4");
    expect(await resolveLinkName("https://x.test/films/Clip%201.mp4", worker({ error: "bad_url" }, 400) as never)).toBe("Clip 1.mp4");
    expect(await resolveLinkName("https://x.test/", worker("not json") as never)).toBe("x.test");
    const down = (async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    expect(await resolveLinkName("https://x.test/", down)).toBe("x.test");
    expect(await fetchLinkMeta("https://x.test/", worker({ name: 5, size: -1, status: 200 }) as never)).toEqual({
      name: null,
      type: null,
      size: null,
      status: 200,
    });
  });
});

describe("reading a link in byte ranges", () => {
  const SIZE = 600_000;
  const bytes = Uint8Array.from({ length: SIZE }, (_, i) => i % 251);
  const ranged = () => {
    const ranges: string[] = [];
    const f = (async (_url: string, init: RequestInit = {}) => {
      const r = new Headers(init.headers).get("range")!;
      ranges.push(r);
      const [a, b] = /bytes=(\d+)-(\d+)/.exec(r)!.slice(1).map(Number) as [number, number];
      return new Response(bytes.slice(a, b + 1), { status: 206 });
    }) as unknown as typeof fetch;
    return { f, ranges };
  };

  it("serves small reads from 256 KB blocks, kept for nearby reads, and big reads directly", async () => {
    const { f, ranges } = ranged();
    const read = httpReader("https://x.test/a.mkv", SIZE, f);
    expect([...(await read(10, 4))]).toEqual([10, 11, 12, 13]);
    expect([...(await read(100, 2))]).toEqual([100, 101]);
    expect(ranges).toEqual(["bytes=0-262143"]);
    // Across a block boundary.
    const across = await read(262_140, 8);
    expect([...across]).toEqual([...bytes.slice(262_140, 262_148)]);
    expect(ranges).toEqual(["bytes=0-262143", "bytes=262144-524287"]);
    const big = await read(1000, 300_000);
    expect(big.length).toBe(300_000);
    expect(big[0]).toBe(1000 % 251);
    expect(ranges.at(-1)).toBe("bytes=1000-300999");
    // At the end, fewer bytes.
    expect((await read(SIZE - 3, 10)).length).toBe(3);
  });

  it("refuses a server that sends the whole file instead of a range", async () => {
    const whole = (async () => new Response(new Uint8Array(10), { status: 200 })) as unknown as typeof fetch;
    await expect(httpReader("https://x.test/a.mkv", SIZE, whole)(0, 16)).rejects.toThrow(/byte ranges/);
  });
});

describe("the fullscreen ring colour", () => {
  it("is the sender's colour at 45 %", () => {
    expect(withAlpha("#CFBDFF", 0.45)).toBe("rgb(207 189 255 / 0.45)");
    expect(withAlpha("nope", 0.45)).toBe("rgb(207 189 255 / 0.45)");
  });
});
