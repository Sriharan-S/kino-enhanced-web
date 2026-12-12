// A direct link's name for Kino for the web (spec §13.4, §18): the browser can't read another site's
// Content-Disposition (servers rarely expose it), so the page asks this Worker (`/api/link?url=…`, same origin), which
// asks the link's server for its first byte (`Range: bytes=0-0`), drops the body unread and answers with the server's
// description only: { name, type, size, status }. Never the file's content; the answer is cached for 5 minutes.
import { cleanLinkName, dispositionName, isPrivateHost, type LinkMeta, mimeOf, sizeFrom } from "../src/core/link";
import type { Waiter } from "./gifs";

export const LINK_PATH = "/api/link";
export const MAX_LINK_URL = 2048;
export const LINK_TIMEOUT_MS = 5000;

export type LinkAnswer = LinkMeta | { error: "forbidden" | "method" | "bad_url" | "upstream" };

const json = (body: LinkAnswer, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

/** Why a link isn't asked about (null: it is): not http(s), too long, with a password, or on this machine or network. */
export function refuseLink(raw: string, local: boolean): string | null {
  if (!raw || raw.length > MAX_LINK_URL) return "length";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "malformed";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "scheme";
  if (u.username || u.password) return "credentials";
  // A Worker running on this machine (wrangler dev, the browser test) may ask this machine.
  if (!local && isPrivateHost(u.hostname)) return "private";
  if (!local && u.port !== "") return "port";
  return null;
}

/**
 * A request from this machine to a Worker running on it (wrangler dev, the browser test): Cloudflare sets
 * CF-Connecting-IP to the client's address, which in production is never a loopback one (and can't be forged).
 */
export function fromThisMachine(request: Request): boolean {
  const ip = request.headers.get("cf-connecting-ip") ?? "";
  return ip === "127.0.0.1" || ip === "::1" || isPrivateHost(new URL(request.url).hostname);
}

export async function handleLink(request: Request, waiter?: Waiter, cache?: Cache, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method" }, 405, { allow: "GET" });
  // Kino's own pages only: a page on another site sends its origin (and the browser says it's cross-site).
  const self = new URL(request.url);
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== self.origin) || (site && site !== "same-origin" && site !== "none")) return json({ error: "forbidden" }, 403);

  const raw = (self.searchParams.get("url") ?? "").trim();
  if (refuseLink(raw, fromThisMachine(request))) return json({ error: "bad_url" }, 400);
  const target = new URL(raw).toString();

  const cacheKey = new Request(`${self.origin}${LINK_PATH}?url=${encodeURIComponent(target)}`);
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), LINK_TIMEOUT_MS);
  let meta: LinkMeta;
  try {
    const res = await fetchImpl(target, { headers: { Range: "bytes=0-0" }, redirect: "follow", signal: ctl.signal });
    // The headers are all it needs: the body is never read.
    void res.body?.cancel().catch(() => {});
    const h = res.headers;
    meta = {
      name: cleanLinkName(dispositionName(h.get("content-disposition"))) || null,
      type: mimeOf(h.get("content-type")),
      size: sizeFrom(res.status, h.get("content-range"), h.get("content-length")),
      status: res.status,
    };
  } catch {
    return json({ error: "upstream" }, 502);
  } finally {
    clearTimeout(timer);
    ctl.abort(); // in case the body is still on its way
  }
  const body = JSON.stringify(meta satisfies LinkAnswer);
  if (cache) {
    const put = cache.put(
      cacheKey,
      new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "max-age=300" } }),
    );
    if (waiter) waiter.waitUntil(put);
    else await put;
  }
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=300" } });
}
