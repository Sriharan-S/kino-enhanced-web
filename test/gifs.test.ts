import { afterEach, describe, expect, it, vi } from "vitest";
import { GIF_SEARCH_UNAVAILABLE, searchGifs } from "../src/core/chat";
import { type Env, handleGifs } from "../worker/gifs";

const KEY = "test-key-not-real";
const env = (key?: string): Env => ({ ASSETS: { fetch: async () => new Response("asset") }, GIPHY_API_KEY: key });
const giphy = {
  data: [
    {
      title: "Party",
      images: {
        fixed_width_small: { url: "https://media.giphy.com/media/a/100w.gif" },
        fixed_height: { url: "https://media.giphy.com/media/a/200.gif", width: "356", height: "200" },
      },
    },
  ],
};

function fakeCache() {
  const m = new Map<string, Response>();
  return {
    match: async (r: Request) => m.get(r.url)?.clone(),
    put: async (r: Request, res: Response) => void m.set(r.url, res),
  } as unknown as Cache;
}

afterEach(() => vi.unstubAllGlobals());

describe("the GIF search Worker (/api/gifs, C-18.4)", () => {
  it("says unavailable without a key, and doesn't call GIPHY", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const res = await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs?q=cat"), env());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(f).not.toHaveBeenCalled();
  });

  it("searches GIPHY with Kino's key and returns only the results, never the key", async () => {
    const f = vi.fn(async (_url: string) => Response.json(giphy));
    vi.stubGlobal("fetch", f);
    const res = await handleGifs(
      new Request("https://app.kino.sriharan.me/api/gifs?q=%20party%20", { headers: { "sec-fetch-site": "same-origin" } }),
      env(KEY),
    );
    expect(res.status).toBe(200);
    const url = new URL(f.mock.calls[0]![0]);
    expect(url.origin + url.pathname).toBe("https://api.giphy.com/v1/gifs/search");
    expect(url.searchParams.get("api_key")).toBe(KEY);
    expect(url.searchParams.get("q")).toBe("party");
    expect(url.searchParams.get("rating")).toBe("pg-13");
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text).results[0].gif).toEqual({
      url: "https://media.giphy.com/media/a/200.gif",
      width: 356,
      height: 200,
      title: "Party",
    });
  });

  it("asks for trending when the query is empty, and cuts long queries", async () => {
    const f = vi.fn(async (_url: string) => Response.json(giphy));
    vi.stubGlobal("fetch", f);
    await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs"), env(KEY));
    expect(new URL(f.mock.calls[0]![0]).pathname).toBe("/v1/gifs/trending");
    await handleGifs(new Request(`https://app.kino.sriharan.me/api/gifs?q=${"x".repeat(80)}`), env(KEY));
    expect(new URL(f.mock.calls[1]![0]).searchParams.get("q")).toHaveLength(50);
  });

  it("refuses other sites and other methods", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const cross = await handleGifs(
      new Request("https://app.kino.sriharan.me/api/gifs?q=a", {
        headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      }),
      env(KEY),
    );
    expect(cross.status).toBe(403);
    const post = await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs", { method: "POST" }), env(KEY));
    expect(post.status).toBe(405);
  });

  it("doesn't pass GIPHY's error through (it could echo the key)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(`bad key ${KEY}`, { status: 429 })),
    );
    const res = await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs?q=a"), env(KEY));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text)).toEqual({ error: "upstream", status: 429 });
  });

  it("answers a repeated search from the cache (case ignored)", async () => {
    const f = vi.fn(async () => Response.json(giphy));
    vi.stubGlobal("fetch", f);
    const cache = fakeCache();
    await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs?q=Cat"), env(KEY), undefined, cache);
    const again = await handleGifs(new Request("https://app.kino.sriharan.me/api/gifs?q=cat"), env(KEY), undefined, cache);
    expect(f).toHaveBeenCalledTimes(1);
    expect((await again.json()).results).toHaveLength(1);
  });
});

describe("searchGifs (the app's side)", () => {
  it("says GIF search is unavailable on a 503 or a page that isn't JSON (the dev server)", async () => {
    await expect(searchGifs("a", undefined, async () => Response.json({ error: "unavailable" }, { status: 503 }))).rejects.toThrow(
      GIF_SEARCH_UNAVAILABLE,
    );
    await expect(
      searchGifs("a", undefined, async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })),
    ).rejects.toThrow(GIF_SEARCH_UNAVAILABLE);
  });

  it("keeps only GIFs from the allowed hosts", async () => {
    const good = {
      previewUrl: "https://media.giphy.com/a/100w.gif",
      gif: { url: "https://media.giphy.com/a/200.gif", width: 1, height: 1, title: null },
    };
    const bad = { previewUrl: "https://evil.example/a.gif", gif: { url: "https://evil.example/b.gif", width: 1, height: 1, title: null } };
    const urls: string[] = [];
    const r = await searchGifs(" cats ", undefined, async (u) => {
      urls.push(String(u));
      return Response.json({ results: [good, bad, null] });
    });
    expect(r).toEqual([good]);
    expect(urls[0]).toBe("/api/gifs?q=cats");
  });
});
