// Keyboard shortcuts: the same rules as the Windows app (C-12.7).
import { describe, expect, it } from "vitest";
import { resolveShortcut, type ShortcutFocus } from "../src/core/shortcuts";

const key = (k: string, focus: ShortcutFocus = "other", repeat = false) => resolveShortcut(k, focus, repeat);

describe("keyboard shortcuts", () => {
  it("resolves every shortcut in the spec, upper or lower case", () => {
    expect(key(" ")).toEqual({ action: "togglePlay" });
    expect(key("k")).toEqual({ action: "togglePlay" });
    expect(key("K")).toEqual({ action: "togglePlay" });
    expect(key("ArrowLeft")).toEqual({ action: "seek", seconds: -5 });
    expect(key("ArrowRight")).toEqual({ action: "seek", seconds: 5 });
    expect(key("j")).toEqual({ action: "seek", seconds: -10 });
    expect(key("L")).toEqual({ action: "seek", seconds: 10 });
    expect(key("ArrowUp")).toEqual({ action: "volumeUp" });
    expect(key("ArrowDown")).toEqual({ action: "volumeDown" });
    expect(key("m")).toEqual({ action: "toggleMute" });
    expect(key("f")).toEqual({ action: "toggleFullscreen" });
    expect(key("n")).toEqual({ action: "next" });
    expect(key("p")).toEqual({ action: "previous" });
    expect(key("Home")).toEqual({ action: "restart" });
  });

  it("leaves other keys, and Esc, to the page", () => {
    for (const k of ["a", "Enter", "Tab", "Escape", "F11"]) expect(key(k)).toBeNull();
  });

  it("never fires while typing", () => {
    for (const k of [" ", "k", "ArrowLeft", "m", "f"]) expect(key(k, "text")).toBeNull();
  });

  it("lets a focused button press itself with Space and Enter, but keeps the rest", () => {
    expect(key(" ", "button")).toBeNull();
    expect(key("Enter", "button")).toBeNull();
    expect(key("k", "button")).toEqual({ action: "togglePlay" });
    expect(key("ArrowRight", "button")).toEqual({ action: "seek", seconds: 5 });
  });

  it("lets lists and other sliders keep their keys, but not the letters", () => {
    for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", " ", "Enter"]) expect(key(k, "ownsArrows")).toBeNull();
    expect(key("k", "ownsArrows")).toEqual({ action: "togglePlay" });
    expect(key("j", "ownsArrows")).toEqual({ action: "seek", seconds: -10 });
  });

  it("swallows held toggles instead of repeating them; held seeks and volume repeat", () => {
    for (const k of [" ", "k", "m", "f", "n", "p", "Home"]) expect(key(k, "other", true)).toEqual({ action: "none" });
    expect(key("ArrowRight", "other", true)).toEqual({ action: "seek", seconds: 5 });
    expect(key("ArrowUp", "other", true)).toEqual({ action: "volumeUp" });
  });
});
