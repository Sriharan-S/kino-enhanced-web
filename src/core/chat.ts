// Chat helpers (spec §18): input cleaning, GIF links and GIPHY search. Port of Kino.Core.Chat, same rules as the theatre.
import type { Gif } from "./protocol";

export const CHAT_MAX_CHARS = 500;
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "👏", "🎉"] as const;
/** At most this many reactions float over the video at once. */
export const MAX_FLOATING_REACTIONS = 6;
export const REACTION_MS = 3000;

/** What the theatre will accept: trimmed, control characters dropped (newlines kept), blank-line runs collapsed. */
export function cleanChatText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, "\n")
      // eslint-disable-next-line no-control-regex -- removing control characters is the point
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Same allow list as the theatre: https GIF links from GIPHY, Tenor or KLIPY media hosts, default port, no user info. */
export function isGifLink(text: string): boolean {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return false;
  }
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    (/^media[0-9]?\.giphy\.com$/.test(u.hostname) ||
      ["i.giphy.com", "media.tenor.com", "c.tenor.com", "static.klipy.com"].includes(u.hostname))
  );
}

/** One GIPHY result: a small preview for the picker, and the GIF to send. */
export interface GifResult {
  previewUrl: string;
  gif: Gif;
}

interface Rendition {
  url?: string;
  width?: string;
  height?: string;
}

interface GiphyResponse {
  data?: {
    title?: string;
    images?: { fixed_height?: Rendition; fixed_width?: Rendition; fixed_width_small?: Rendition; original?: Rendition };
  }[];
}

const toInt = (s: string | undefined) => {
  const n = s ? parseInt(s, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function parseGiphy(response: GiphyResponse | null | undefined): GifResult[] {
  const out: GifResult[] = [];
  for (const d of response?.data ?? []) {
    const preview = d.images?.fixed_width_small ?? d.images?.fixed_width;
    const send = d.images?.fixed_height ?? d.images?.original;
    if (!preview?.url || !send?.url || !isGifLink(send.url)) continue;
    out.push({
      previewUrl: preview.url,
      gif: {
        url: send.url,
        width: toInt(send.width),
        height: toInt(send.height),
        title: d.title?.trim() ? d.title.trim().slice(0, 100) : null,
      },
    });
  }
  return out;
}

/** Thrown when this server has no GIF search (no GIPHY key set, or the dev server, which has no Worker). */
export const GIF_SEARCH_UNAVAILABLE = "GIF search isn't available here. Pasting a GIPHY or Tenor GIF link still works.";

/**
 * GIPHY search through Kino's own Worker (`/api/gifs`, same origin), which adds Kino's GIPHY key: the key never reaches
 * the browser, and GIF traffic never touches the theatre (§18, §20). Trending when the query is empty.
 */
export async function searchGifs(query: string, signal?: AbortSignal, fetchFn: typeof fetch = fetch): Promise<GifResult[]> {
  const res = await fetchFn(`/api/gifs?${new URLSearchParams({ q: query.trim().slice(0, 50) })}`, { signal });
  const json = /json/.test(res.headers.get("content-type") ?? "")
    ? ((await res.json().catch(() => null)) as { results?: unknown; error?: string } | null)
    : null;
  if (res.status === 503 || !json) throw new Error(GIF_SEARCH_UNAVAILABLE);
  if (!res.ok || !Array.isArray(json.results)) throw new Error(`GIF search failed (${res.status}).`);
  // Show only what a GIPHY answer could hold: GIFs from the allowed hosts.
  return (json.results as GifResult[]).filter(
    (r) => typeof r?.previewUrl === "string" && isGifLink(r.previewUrl) && typeof r.gif?.url === "string" && isGifLink(r.gif.url),
  );
}

/** A GIF link pasted into chat, sent as a GIF (no key needed). */
export function gifFromLink(url: string): Gif {
  return { url: url.trim(), width: null, height: null, title: null };
}
