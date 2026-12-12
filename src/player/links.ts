// Direct links (spec §13.4, C-14.3, C-15.4): what the link's server says before the <video> is given it, the name the
// link gets, and how it is loaded. A server that lets this page read its answers (CORS) is loaded in CORS mode, which
// a Cross-Origin-Resource-Policy doesn't block (Google Drive sends `same-site`), and a Matroska file the browser can't
// open is read in byte ranges and rewrapped as MP4 like a local one; any other link loads as before.
import { diag } from "../core/diag";
import { type FileInspection, inspectMedia, type ReadAt, thisBrowser } from "../core/formats";
import { type LinkMeta, linkName, mimeOf, sizeFrom } from "../core/link";
import { forceRemux, type LocalFeed, MkvRemux } from "./remux";

/** What the link's server said to this page. */
export interface LinkProbe {
  /** Why it won't play, when the server says so (a refusal, or a web page), else null. */
  problem: string | null;
  /** The page could read the server's answer: the server allows this page (CORS), so the video loads in CORS mode. */
  cors: boolean;
  /** The Content-Type (without parameters), when the page could read it. */
  type: string | null;
  /** The file's size in bytes, when the page could read it. */
  size: number | null;
}

export const WEB_PAGE =
  "That link is a web page, not a video file. Use a direct link to the video itself (for example one ending in .mp4 or .webm).";

const isHtml = (type: string | null) => !!type && /^(text\/html|application\/xhtml\+xml)$/.test(type);

function refused(status: number, statusText: string): string {
  const what =
    status === 404 || status === 410 ? "the video isn't there any more" : "it may be private, expired, or blocked on your network";
  return `The link answered ${status}${statusText ? ` ${statusText}` : ""}: ${what}.`;
}

/** One request to the link's server from this page; null when it refused the page (CORS), is offline or too slow. */
async function ask(fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, mode: "cors", cache: "no-store", referrerPolicy: "no-referrer", signal: ctl.signal });
    if (init.method === "GET") {
      // Only the headers are wanted: the rest of the body is never read.
      void res.body?.cancel().catch(() => {});
      ctl.abort();
    }
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks the link's server about it: HEAD first; when HEAD fails, isn't 2xx, or says a web page, no type or an empty
 * file (Google Drive answers HEAD with an empty web page), the first 16 bytes with a ranged GET. It is called a web page
 * only when the GET says so too.
 */
export async function probeLinkHttp(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<LinkProbe> {
  const head = await ask(fetchImpl, url, { method: "HEAD" }, timeoutMs);
  const headType = mimeOf(head?.headers.get("content-type"));
  const headLength = head?.headers.get("content-length")?.trim() ?? null;
  if (head && head.ok && headType && !isHtml(headType) && headLength !== "0")
    return { problem: null, cors: true, type: headType, size: headLength && /^\d+$/.test(headLength) ? Number(headLength) : null };

  const get = await ask(fetchImpl, url, { method: "GET", headers: { Range: "bytes=0-15" } }, timeoutMs);
  if (!get) {
    // The GET didn't get through: only a refusal HEAD reported (not 405/501: no HEAD there) is worth saying.
    const problem = head && head.status >= 400 && head.status !== 405 && head.status !== 501 ? refused(head.status, head.statusText) : null;
    return { problem, cors: !!head, type: null, size: null };
  }
  if (get.status >= 400) return { problem: refused(get.status, get.statusText), cors: true, type: null, size: null };
  const type = mimeOf(get.headers.get("content-type"));
  if (isHtml(type)) return { problem: WEB_PAGE, cors: true, type, size: null };
  return {
    problem: null,
    cors: true,
    type,
    size: sizeFrom(get.status, get.headers.get("content-range"), get.headers.get("content-length")),
  };
}

/** Asks the server about a link; a reason to show, or null when there is none it can tell. */
export async function probeLink(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<string | null> {
  return (await probeLinkHttp(url, fetchImpl, timeoutMs)).problem;
}

/** The app's own Worker's answer about a link (`/api/link`): its file name, type and size; null when it can't say. */
export async function fetchLinkMeta(url: string, fetchImpl: typeof fetch = fetch, timeoutMs = 7000): Promise<LinkMeta | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`/api/link?url=${encodeURIComponent(url)}`, { signal: ctl.signal });
    if (!res.ok) return null;
    const m = (await res.json()) as Partial<LinkMeta>;
    if (typeof m !== "object" || m === null || typeof m.status !== "number") return null;
    return {
      name: typeof m.name === "string" ? m.name : null,
      type: typeof m.type === "string" ? m.type : null,
      size: typeof m.size === "number" && Number.isFinite(m.size) && m.size > 0 ? m.size : null,
      status: m.status,
    };
  } catch {
    return null; // no Worker (a plain static server), offline, or too slow
  } finally {
    clearTimeout(timer);
  }
}

/** A link's playlist name: the server's file name (via /api/link), else the end of its path, else its host. */
export async function resolveLinkName(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  return linkName(url, (await fetchLinkMeta(url, fetchImpl))?.name);
}

/** Everything known about a link before it loads. */
export interface LinkFacts {
  probe: LinkProbe;
  meta: LinkMeta | null;
  /** The file's size: from the page's own probe, else from /api/link. */
  size: number | null;
}

/** How long what a link's server said is reused. */
const FACTS_MS = 5 * 60_000;
const facts = new Map<string, { at: number; facts: Promise<LinkFacts> }>();

/** The probe and /api/link together, asked once per link for 5 minutes. */
export function linkFacts(url: string, fetchImpl: typeof fetch = fetch): Promise<LinkFacts> {
  const now = Date.now();
  for (const [k, v] of facts) if (now - v.at > FACTS_MS) facts.delete(k);
  const known = facts.get(url);
  if (known) return known.facts;
  const p = Promise.all([probeLinkHttp(url, fetchImpl), fetchLinkMeta(url, fetchImpl)]).then(([probe, meta]) => ({
    probe,
    meta,
    size: probe.size ?? meta?.size ?? null,
  }));
  facts.set(url, { at: now, facts: p });
  return p;
}

/** Links whose server let the page's fetch through but not the video's CORS load: they load the old way. */
const noCors = new Set<string>();

/** Whether the video loads this link in CORS mode. */
export const corsFor = (url: string, f: LinkFacts | null | undefined) => !!f?.probe.cors && !noCors.has(url);

/** The CORS load failed: load the link without it from now on. Whether that is new (worth one more try). */
export function dropCors(url: string): boolean {
  if (noCors.has(url)) return false;
  noCors.add(url);
  return true;
}

/** Small reads come from blocks this big, kept for nearby reads (a Matroska header is many small reads). */
const BLOCK = 256 * 1024;
const MAX_BLOCKS = 16;

/** Reads a link in byte ranges (the server must answer 206); for the format check and the MKV rewrap. */
export function httpReader(url: string, size: number, fetchImpl: typeof fetch = fetch): ReadAt {
  const range = async (start: number, end: number): Promise<Uint8Array> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetchImpl(url, {
          headers: { Range: `bytes=${start}-${end - 1}` },
          mode: "cors",
          cache: "no-store",
          referrerPolicy: "no-referrer",
        });
        if (res.status !== 206) {
          void res.body?.cancel().catch(() => {});
          throw new RangeError(`the server doesn't send byte ranges (${res.status})`);
        }
        return new Uint8Array(await res.arrayBuffer());
      } catch (e) {
        if (e instanceof RangeError || attempt >= 2) throw e;
      }
    }
  };
  const blocks = new Map<number, Promise<Uint8Array>>();
  const block = (n: number) => {
    let b = blocks.get(n);
    if (b)
      blocks.delete(n); // to the newest end
    else b = range(n * BLOCK, Math.min(size, (n + 1) * BLOCK));
    blocks.set(n, b);
    b.catch(() => blocks.delete(n));
    while (blocks.size > MAX_BLOCKS) blocks.delete(blocks.keys().next().value!);
    return b;
  };
  return async (offset, length) => {
    const end = Math.min(size, offset + length);
    if (end <= offset) return new Uint8Array(0);
    if (end - offset > BLOCK) return range(offset, end);
    const first = Math.floor(offset / BLOCK);
    const last = Math.floor((end - 1) / BLOCK);
    const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => block(first + i)));
    const out = new Uint8Array(end - offset);
    let at = 0;
    for (let i = 0; i < parts.length; i++) {
      const base = (first + i) * BLOCK;
      const from = Math.max(offset, base) - base;
      const to = Math.min(end, base + parts[i]!.length) - base;
      out.set(parts[i]!.subarray(from, to), at);
      at += to - from;
    }
    return at === out.length ? out : out.subarray(0, at);
  };
}

/** A link ready to load: what its server said, and (when it can be read in ranges) what it holds. */
export interface PreparedLink {
  facts: LinkFacts;
  inspection: FileInspection | null;
  /** Its name: the server's file name, else the end of its path, else its host. */
  name: string;
}

/** The format check reads a few blocks; a server slower than this is left to the browser. */
const INSPECT_MS = 10_000;

/** Asks about a link and, when its server allows it, reads what it holds (C-15.3, C-15.4). Never fails. */
export async function prepareLink(url: string, fetchImpl: typeof fetch = fetch): Promise<PreparedLink> {
  try {
    return await prepare(url, fetchImpl);
  } catch {
    return {
      facts: { probe: { problem: null, cors: false, type: null, size: null }, meta: null, size: null },
      inspection: null,
      name: linkName(url),
    };
  }
}

async function prepare(url: string, fetchImpl: typeof fetch): Promise<PreparedLink> {
  const f = await linkFacts(url, fetchImpl);
  const name = linkName(url, f.meta?.name);
  if (!f.probe.cors || !f.size || f.probe.problem) return { facts: f, inspection: null, name };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inspection = await Promise.race([
    inspectMedia(httpReader(url, f.size, fetchImpl), f.size, thisBrowser(), forceRemux()),
    new Promise<null>((r) => (timer = setTimeout(() => r(null), INSPECT_MS))),
  ]);
  clearTimeout(timer);
  if (inspection?.plan) diag.add("media", `link: rewrap as MP4 (${inspection.plan.why})`);
  if (inspection?.problem) diag.add("media", `format: ${inspection.problem}`);
  return { facts: f, inspection, name };
}

/**
 * Loads a link into the <video>: a Matroska file the browser can't open, rewrapped from byte ranges; otherwise the
 * link itself, in CORS mode when its server allows this page (so a Cross-Origin-Resource-Policy doesn't block it).
 */
export function openLink(url: string, video: HTMLVideoElement, prepared: PreparedLink | null): LocalFeed {
  const { facts: f, inspection } = prepared ?? { facts: null, inspection: null };
  if (inspection?.plan && inspection.header && f?.size && corsFor(url, f)) {
    try {
      const r = new MkvRemux(httpReader(url, f.size), inspection.header, inspection.plan, video);
      video.removeAttribute("crossorigin");
      return { url: r.url, remuxed: true, dispose: () => r.dispose() };
    } catch (e) {
      diag.add("media", `remux unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (corsFor(url, f)) video.crossOrigin = "anonymous";
  else video.removeAttribute("crossorigin");
  diag.add("media", `link: ${video.crossOrigin ? "CORS" : "plain"} load`);
  return { url, remuxed: false, dispose: () => {} };
}
