// Direct links (spec §13.4): what a link's server says about it, and the name it gets on the playlist. Pure, so the
// app's Worker (/api/link) and the page share it and it is unit tested.

/** The longest name a link gets (the theatre allows 260). */
export const MAX_LINK_NAME = 200;

/** Control characters removed, whitespace collapsed, trimmed, at most 200 characters; "" when nothing is left. */
export function cleanLinkName(name: string | null | undefined): string {
  if (typeof name !== "string") return "";
  const s = name
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // UTF-16 units, as the theatre counts; never half of a surrogate pair.
  return s
    .slice(0, MAX_LINK_NAME)
    .replace(/[\ud800-\udbff]$/, "")
    .trim();
}

/**
 * The name for a link when its server doesn't name the file: the last part of its path (decoded), else its host, else
 * "Link". Never empty.
 */
export function linkFallbackName(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return cleanLinkName(url) || "Link";
  }
  const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // a stray % in the path: keep it as written
  }
  return cleanLinkName(decoded) || cleanLinkName(u.hostname) || "Link";
}

/** A link's playlist name: the file name its server gives (Content-Disposition), else the fallback. Never empty. */
export function linkName(url: string, served?: string | null): string {
  return cleanLinkName(served) || linkFallbackName(url);
}

/**
 * The file name in a Content-Disposition header: `filename*` (RFC 5987/6266, percent-encoded with a charset) first,
 * then `filename` (quoted, with backslash escapes, or a bare token). Null when there is none. Path parts are dropped.
 */
export function dispositionName(header: string | null | undefined): string | null {
  if (!header) return null;
  const params = new Map<string, string>();
  // Parameters: name=token or name="quoted \" string", separated by semicolons.
  const re = /;\s*([^\s=;]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  for (let m = re.exec(header); m; m = re.exec(header)) {
    const key = m[1]!.toLowerCase();
    if (params.has(key)) continue;
    params.set(key, m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : m[3]!.trim());
  }
  const extended = params.get("filename*");
  if (extended) {
    const ext = /^([^']*)'[^']*'(.*)$/.exec(extended);
    if (ext) {
      const decoded = decodeExtended(ext[1]!, ext[2]!);
      const name = decoded === null ? "" : baseName(decoded);
      if (name) return name;
    }
  }
  const plain = params.get("filename");
  if (plain) {
    // Some servers percent-encode the plain form too; decode it only when that is clearly what happened.
    let name = plain;
    if (/%[0-9a-f]{2}/i.test(name) && !/\s/.test(name)) {
      try {
        name = decodeURIComponent(name);
      } catch {
        // not percent-encoding after all
      }
    }
    const base = baseName(name);
    if (base) return base;
  }
  return null;
}

function decodeExtended(charset: string, value: string): string | null {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "%" && /^[0-9a-f]{2}$/i.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(...new TextEncoder().encode(c));
  }
  const label = charset.trim().toLowerCase() || "utf-8";
  try {
    return new TextDecoder(label === "iso-8859-1" || label === "latin1" ? "latin1" : label, { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

/** The last part of a path ("a/b\\c.mkv" → "c.mkv"), so a server can't hand over a folder. */
const baseName = (s: string) => s.split(/[/\\]/).pop()!.trim();

/** What /api/link answers: the server's own description of the file (nothing of the file itself). */
export interface LinkMeta {
  /** The file name from Content-Disposition (cleaned), or null. */
  name: string | null;
  /** The Content-Type without parameters, or null. */
  type: string | null;
  /** The whole file's size in bytes (from Content-Range, or Content-Length of a full answer), or null. */
  size: number | null;
  /** The server's HTTP status. */
  status: number;
}

/** The file's size from a ranged answer's Content-Range ("bytes 0-0/1234"), else a full answer's Content-Length. */
export function sizeFrom(status: number, contentRange: string | null, contentLength: string | null): number | null {
  const total = /\/\s*(\d+)\s*$/.exec(contentRange ?? "")?.[1];
  if (total) return Number(total);
  if (status === 200 && contentLength && /^\d+$/.test(contentLength.trim())) return Number(contentLength.trim());
  return null;
}

/** "video/x-matroska; charset=…" → "video/x-matroska"; null for none. */
export const mimeOf = (type: string | null | undefined): string | null => type?.split(";")[0]!.trim().toLowerCase() || null;

/** Whether a host is this machine or a private network (the Worker never asks those). */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "0.0.0.0" || h === "::" || h === "::1") return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (h.includes(":")) return /^(fc|fd|fe8|fe9|fea|feb)/.test(h) || h.startsWith("::ffff:");
  return false;
}
