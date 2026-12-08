import { describe, expect, it } from "vitest";
import { CHAT_PALETTE, chatColor, chatInitial, fnv1a } from "../src/core/chatColors";

describe("chat colours (the same on every client)", () => {
  it("hashes with 32-bit FNV-1a", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("abc")).toBe(0x1a47e90b);
  });

  it("picks the palette by hash, and index 0 without an id", () => {
    expect(chatColor("abc")).toBe(CHAT_PALETTE[3]);
    expect(chatColor(null)).toBe(CHAT_PALETTE[0]);
    expect(chatColor("0f9e8d7c6b5a")).toBe(CHAT_PALETTE[fnv1a("0f9e8d7c6b5a") % 8]);
  });

  it("takes the first letter or digit of the name", () => {
    expect(chatInitial("sriharan")).toBe("S");
    expect(chatInitial("  _9lives")).toBe("9");
    expect(chatInitial("élan")).toBe("É");
    expect(chatInitial("🎬")).toBe("?");
    expect(chatInitial(null)).toBe("?");
  });
});
