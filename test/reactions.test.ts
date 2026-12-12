import { describe, expect, it } from "vitest";
import { REACTIONS } from "../src/core/chat";
import {
  MAX_REMEMBERED,
  parseEmojiGroups,
  parseUse,
  quickBar,
  recordUse,
  type ReactionUse,
  searchEmoji,
  toneKey,
  usageKey,
  withTone,
} from "../src/core/reactions";
import { EMOJI_GROUPS } from "../src/ui/emoji.generated";

const uses = (...list: [string, number][]): ReactionUse => {
  let u: ReactionUse = {};
  for (const [e, at] of list) u = recordUse(u, e, at);
  return u;
};

describe("the quick reaction bar (C-18.3)", () => {
  it("is the legacy eight for a new profile, with or without react.emoji", () => {
    expect(quickBar({}, true)).toEqual([...REACTIONS]);
    expect(quickBar({}, false)).toEqual([...REACTIONS]);
  });

  it("puts the most used first, the most recent first among equals, then fills from the legacy eight", () => {
    const u = uses(["🦄", 1], ["🔥", 2], ["🦄", 3], ["🥳", 4], ["👍", 5]);
    // 🦄 ×2; then 👍 (5), 🥳 (4), 🔥 (2) once each; then the legacy eight in order without repeats.
    expect(quickBar(u, true)).toEqual(["🦄", "👍", "🥳", "🔥", "❤️", "😂", "😮", "😢"]);
    expect(u["🦄"]).toEqual({ count: 2, last: 3 });
  });

  it("has 8 slots, all frequent ones once there are enough", () => {
    const list: [string, number][] = ["🍕", "🍔", "🌮", "🍣", "🍩", "🍪", "🍫", "🍿", "🥨"].map((e, i) => [e, i]);
    const u = uses(...list, ["🍕", 20]);
    const bar = quickBar(u, true);
    expect(bar).toHaveLength(8);
    expect(bar[0]).toBe("🍕");
    expect(bar.slice(1)).toEqual(["🥨", "🍿", "🍫", "🍪", "🍩", "🍣", "🌮"]); // 🍔 is the oldest single use: left out
  });

  it("only counts the legacy eight against a theatre without react.emoji", () => {
    const u = uses(["🦄", 1], ["🦄", 2], ["🎉", 3]);
    expect(quickBar(u, false)).toEqual(["🎉", "👍", "❤️", "😂", "😮", "😢", "🔥", "👏"]);
  });

  it("remembers at most 64 emoji, dropping the least used, then the oldest", () => {
    let u: ReactionUse = recordUse(recordUse({}, "👍", 0), "👍", 1);
    for (let i = 0; i < MAX_REMEMBERED + 5; i++) u = recordUse(u, String.fromCodePoint(0x1f600 + i), 10 + i);
    expect(Object.keys(u)).toHaveLength(MAX_REMEMBERED);
    expect(u["👍"]!.count).toBe(2);
    expect(u["😀"]).toBeUndefined(); // the oldest single uses went first
    expect(u[String.fromCodePoint(0x1f600 + MAX_REMEMBERED + 4)]).toBeDefined();
  });

  it("reads stored counts safely, and keeps them per profile", () => {
    expect(parseUse(null)).toEqual({});
    expect(parseUse("not json")).toEqual({});
    expect(parseUse("[1,2]")).toEqual({});
    expect(parseUse(JSON.stringify({ "🦄": { count: 3, last: 9 }, "🔥": { count: "x" }, "": { count: 1, last: 1 } }))).toEqual({
      "🦄": { count: 3, last: 9 },
    });
    expect(usageKey("default")).toBe("kino.reactions");
    expect(usageKey("2")).toBe("kino.reactions.2");
    expect(toneKey("2")).toBe("kino.emojiTone.2");
  });
});

describe("the emoji picker's list", () => {
  const groups = parseEmojiGroups(EMOJI_GROUPS);
  const all = groups.flatMap((g) => g.emoji);
  const find = (name: string) => all.find((e) => e.name === name)!;

  it("has the Unicode groups, each emoji one grapheme, the legacy eight included", () => {
    expect(groups.map((g) => g.name)).toEqual([
      "Smileys & Emotion",
      "People & Body",
      "Animals & Nature",
      "Food & Drink",
      "Travel & Places",
      "Activities",
      "Objects",
      "Symbols",
      "Flags",
    ]);
    expect(all.length).toBeGreaterThan(1800);
    const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    for (const e of all) expect([...seg.segment(e.emoji)], e.name).toHaveLength(1);
    for (const r of REACTIONS) expect(all.some((e) => e.emoji === r)).toBe(true);
    expect(new Set(all.map((e) => e.emoji)).size).toBe(all.length);
  });

  it("applies a skin tone after the first code point, only where Unicode has one", () => {
    expect(withTone(find("thumbs up"), 3)).toBe("👍🏽");
    expect(withTone(find("thumbs up"), 0)).toBe("👍");
    expect(withTone(find("detective"), 5)).toBe("🕵🏿"); // the U+FE0F after 🕵 goes
    expect(withTone(find("woman technologist"), 1)).toBe("👩🏻‍💻");
    expect(withTone(find("unicorn"), 3)).toBe("🦄");
    expect(find("people holding hands").toned).toBe(false); // two people: no single tone
  });

  it("searches by the start of words in the name, or the emoji itself", () => {
    const names = (q: string) => searchEmoji(all, q).map((e) => e.name);
    expect(names("unicorn")).toEqual(["unicorn"]);
    expect(names("thumb up")).toContain("thumbs up");
    expect(names("THUMBS")).toEqual(["thumbs up", "thumbs down"]);
    expect(names("flag ind")).toContain("flag: India");
    expect(names("🦄")).toEqual(["unicorn"]);
    expect(names("")).toEqual([]);
    expect(names("zzzz")).toEqual([]);
  });
});
