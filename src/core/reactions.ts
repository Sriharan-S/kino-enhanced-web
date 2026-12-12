// Reactions (spec §18.3): the quick bar of frequently used reactions and the emoji picker's list. Pure rules, unit tested;
// the same on every client.
//
// Quick bar (8 slots): the reactions this profile sent most, most used first, ties broken by the most recent; empty
// slots are filled with the legacy eight in their order (so a new profile sees exactly the legacy eight). Remembered on
// this device, per profile (`kino.reactions`, `kino.reactions.<profile>`), at most 64 emoji (the least used, then the
// oldest, go first). Against a theatre without `react.emoji` only the legacy eight can be sent, so only they count.
// The bar is worked out on entering a screen and after each pick from the picker, not after each quick-bar click, so a
// button never moves under the pointer.
import { REACTIONS } from "./chat";

export const QUICK_SLOTS = 8;
export const MAX_REMEMBERED = 64;

/** Times sent and the last time (Unix ms), per emoji. */
export type ReactionUse = Record<string, { count: number; last: number }>;

export const isLegacyReaction = (emoji: string) => (REACTIONS as readonly string[]).includes(emoji);

/** Counts one more use, then keeps the MAX_REMEMBERED most used (most recent first among equals). */
export function recordUse(use: ReactionUse, emoji: string, now: number): ReactionUse {
  const next = { ...use, [emoji]: { count: (use[emoji]?.count ?? 0) + 1, last: now } };
  const ranked = rank(next);
  if (ranked.length <= MAX_REMEMBERED) return next;
  return Object.fromEntries(ranked.slice(0, MAX_REMEMBERED).map((e) => [e, next[e]!]));
}

/** Most used first; equal counts: the most recent first; then the emoji itself, so the order is always the same. */
function rank(use: ReactionUse): string[] {
  return Object.keys(use).sort((a, b) => use[b]!.count - use[a]!.count || use[b]!.last - use[a]!.last || (a < b ? -1 : a > b ? 1 : 0));
}

/** The quick bar: up to 8 frequently used reactions, the rest filled from the legacy eight. */
export function quickBar(use: ReactionUse, anyEmoji: boolean): string[] {
  const bar = rank(use)
    .filter((e) => anyEmoji || isLegacyReaction(e))
    .slice(0, QUICK_SLOTS);
  for (const e of REACTIONS) if (bar.length < QUICK_SLOTS && !bar.includes(e)) bar.push(e);
  return bar;
}

/** Reads the stored counts, dropping anything malformed. */
export function parseUse(raw: string | null): ReactionUse {
  const out: ReactionUse = {};
  try {
    const v = JSON.parse(raw ?? "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    for (const [e, x] of Object.entries(v as Record<string, unknown>)) {
      const r = x as { count?: unknown; last?: unknown } | null;
      if (typeof e === "string" && e.length > 0 && e.length <= 32 && r && Number.isFinite(r.count) && Number.isFinite(r.last))
        out[e] = { count: Math.max(1, Math.floor(r.count as number)), last: r.last as number };
    }
  } catch {
    // nothing remembered
  }
  return out;
}

/** Storage keys for this profile (`?profile=` in the address; "default" has none). */
export const usageKey = (profile: string) => (profile === "default" ? "kino.reactions" : `kino.reactions.${profile}`);
export const toneKey = (profile: string) => (profile === "default" ? "kino.emojiTone" : `kino.emojiTone.${profile}`);

// ---- The picker's list ----

export interface EmojiEntry {
  emoji: string;
  name: string;
  /** A skin tone can be applied (see withTone). */
  toned: boolean;
}

/** Skin tones: none, then U+1F3FB (light) to U+1F3FF (dark). */
export const TONES = ["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"] as const;

/** The emoji with a skin tone after its first code point (a U+FE0F right there goes), e.g. 👍 → 👍🏽, 🕵️ → 🕵🏽. */
export function withTone(e: EmojiEntry, tone: number): string {
  const t = TONES[tone] ?? "";
  if (!e.toned || !t) return e.emoji;
  const first = String.fromCodePoint(e.emoji.codePointAt(0)!);
  return first + t + e.emoji.slice(first.length).replace(/^️/, "");
}

/** Reads the generated list ("<emoji><~ if toned> <name>" entries separated by "|"). */
export function parseEmojiGroups(groups: readonly (readonly [string, string])[]): { name: string; emoji: EmojiEntry[] }[] {
  return groups.map(([name, entries]) => ({
    name,
    emoji: entries.split("|").map((x) => {
      const space = x.indexOf(" ");
      const head = x.slice(0, space);
      const toned = head.endsWith("~");
      return { emoji: toned ? head.slice(0, -1) : head, name: x.slice(space + 1), toned };
    }),
  }));
}

/** Words of a name or query: lower case, split on anything but letters and digits (so "o’clock" → "o", "clock"). */
const words = (s: string) =>
  s
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Search by name: every word of the query starts a word of the name ("thumb up" finds "thumbs up"); or the emoji itself. */
export function searchEmoji(list: readonly EmojiEntry[], query: string): EmojiEntry[] {
  const q = query.trim();
  if (!q) return [];
  const want = words(q);
  return list.filter((e) => {
    if (e.emoji === q) return true;
    if (want.length === 0) return false;
    const have = words(e.name);
    return want.every((w) => have.some((h) => h.startsWith(w)));
  });
}
