// Muting or hiding someone's chat on this device (C-18.9, C-18.10).
import { beforeEach, describe, expect, it } from "vitest";
import { ChatQuiet } from "../src/core/quiet";

const data = new Map<string, string>();
beforeEach(() => {
  data.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
});

describe("quieting someone's chat", () => {
  it("mutes pop-ups or hides, per screen, and remembers it", () => {
    const q = new ChatQuiet();
    q.useScreen("s1");
    q.set("bob", "mute");
    q.set("eve", "hide");
    expect([q.silenced("bob"), q.hidden("bob")]).toEqual([true, false]);
    expect([q.silenced("eve"), q.hidden("eve")]).toEqual([true, true]);
    expect(q.silenced("amy")).toBe(false);

    const again = new ChatQuiet();
    again.useScreen("s1");
    expect(again.of("eve")).toBe("hide");
    again.useScreen("s2");
    expect(again.of("eve")).toBeNull();
  });

  it("undoes, and forgets the screen once nobody is quieted", () => {
    const q = new ChatQuiet();
    q.useScreen("s1");
    let calls = 0;
    q.on(() => calls++);
    q.set("bob", "hide");
    q.set("bob", null);
    expect(q.of("bob")).toBeNull();
    expect(data.has("kino.quiet.s1")).toBe(false);
    expect(calls).toBe(2);
  });

  it("shows everyone hidden again at once, keeping mutes", () => {
    const q = new ChatQuiet();
    q.useScreen("s1");
    q.set("bob", "hide");
    q.set("eve", "hide");
    q.set("amy", "mute");
    q.showAllHidden();
    expect([q.of("bob"), q.of("eve"), q.of("amy")]).toEqual([null, null, "mute"]);
  });
});
