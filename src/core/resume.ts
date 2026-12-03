// Resume positions (spec §13.7, roadmap C-13.21), on this device only: where each file or link was left, saved every
// 5 s while playing. Inside a screen nothing is applied by itself (the shared timeline rules); someone who may seek is
// offered "Resume from m:ss" when an item they watched before starts.
import type { Item } from "./protocol";
import { load, store } from "./net";

export const RESUME_KEY = "kino.resume";
export const SAVE_EVERY_MS = 5000;
/** Positions under this aren't worth resuming. */
export const MIN_RESUME_S = 10;
/** Within this of the end the file counts as finished, and its position is forgotten. */
export const END_MARGIN_S = 15;
export const MAX_ENTRIES = 500;

type Entries = Record<string, { pos: number; at: number }>;

/** What a position is remembered by: a link's address, or a file's name and length (as picture settings). */
export function mediaKey(item: Item): string {
  return item.kind === "local" ? `${item.name}|${item.duration == null ? "" : Math.round(item.duration)}` : (item.url ?? item.id);
}

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}
const local: KeyValue = { get: load, set: store };

function read(kv: KeyValue): Entries {
  try {
    const v = JSON.parse(kv.get(RESUME_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Entries) : {};
  } catch {
    return {};
  }
}

/** Saves a position under the rules: too early is ignored, near the end forgets it, at most 500 are kept. */
export function savePosition(key: string, pos: number, duration: number | null, now = Date.now(), kv: KeyValue = local) {
  if (!Number.isFinite(pos)) return;
  const all = read(kv);
  if (duration !== null && duration > 0 && pos >= duration - END_MARGIN_S) delete all[key];
  else if (pos < MIN_RESUME_S) return;
  else all[key] = { pos: Math.round(pos * 10) / 10, at: now };
  const keys = Object.keys(all);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => all[a]!.at - all[b]!.at);
    for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete all[k];
  }
  kv.set(RESUME_KEY, Object.keys(all).length ? JSON.stringify(all) : null);
}

/** Where this file or link was left, or null. */
export function resumePosition(key: string, kv: KeyValue = local): number | null {
  const e = read(kv)[key];
  return e && Number.isFinite(e.pos) && e.pos >= MIN_RESUME_S ? e.pos : null;
}

export function forgetPosition(key: string, kv: KeyValue = local) {
  const all = read(kv);
  if (!(key in all)) return;
  delete all[key];
  kv.set(RESUME_KEY, Object.keys(all).length ? JSON.stringify(all) : null);
}
