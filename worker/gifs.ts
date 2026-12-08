// GIF search for Kino for the web (spec §18): the browser asks this Worker (`/api/gifs?q=…`, same origin), and the Worker
// asks GIPHY with Kino's key, kept as the Worker secret GIPHY_API_KEY. The key never reaches the browser; searches never
// touch the theatre. Results are cached for 10 minutes per data centre, per lower-cased query.
import { type GifResult, parseGiphy } from "../src/core/chat";

export const GIFS_PATH = "/api/gifs";
export const MAX_GIF_QUERY = 50;

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  GIPHY_API_KEY?: string;
}

export interface Waiter {
  waitUntil(promise: Promise<unknown>): void;
}

/** What /api/gifs answers: results, or why there are none ("unavailable": no key on this server). */
export type GifsAnswer = { results: GifResult[] } | { error: "unavailable" | "forbidden" | "method" | "upstream"; status?: number };

const json = (body: GifsAnswer, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

export async function handleGifs(request: Request, env: Env, waiter?: Waiter, cache?: Cache): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method" }, 405, { allow: "GET" });
  const key = env.GIPHY_API_KEY?.trim();
  if (!key) return json({ error: "unavailable" }, 503);

  // Kino's own pages only: a page on another site sends its origin (and the browser says it's cross-site).
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== url.origin) || (site && site !== "same-origin" && site !== "none")) return json({ error: "forbidden" }, 403);

  const query = (url.searchParams.get("q") ?? "").trim().slice(0, MAX_GIF_QUERY);
  const cacheKey = new Request(`${url.origin}${GIFS_PATH}?q=${encodeURIComponent(query.toLowerCase())}`);
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;

  const q = new URLSearchParams({ api_key: key, limit: "24", rating: "pg-13" });
  if (query) {
    q.set("q", query);
    q.set("lang", "en");
  }
  let upstream: Response;
  try {
    upstream = await fetch(`https://api.giphy.com/v1/gifs/${query ? "search" : "trending"}?${q}`);
  } catch {
    return json({ error: "upstream" }, 502);
  }
  // Never pass GIPHY's own answer through: it could echo the request (and so the key).
  if (!upstream.ok) return json({ error: "upstream", status: upstream.status }, 502);
  const results = parseGiphy((await upstream.json().catch(() => null)) as Parameters<typeof parseGiphy>[0]);
  const body = JSON.stringify({ results } satisfies GifsAnswer);
  if (cache) {
    const put = cache.put(
      cacheKey,
      new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "max-age=600" } }),
    );
    if (waiter) waiter.waitUntil(put);
    else await put;
  }
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=300" } });
}
