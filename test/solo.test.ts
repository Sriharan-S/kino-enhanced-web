// Watching alone (C-13.22): what plays, under which key, where it resumes, and what a screen gets.
import { describe, expect, it } from "vitest";
import type { Item } from "../src/core/protocol";
import { type KeyValue, mediaKey, RESUME_KEY } from "../src/core/resume";
import { resolveShortcut } from "../src/core/shortcuts";
import {
  carryIntoScreen,
  resumedNotice,
  type SoloSource,
  soloKey,
  soloLink,
  soloPick,
  soloResume,
  soloShortcut,
  soloTitle,
  YOUTUBE_ALONE,
} from "../src/core/solo";

const file = (name: string, type = "") => new File([new Uint8Array(4)], name, { type });
const memory = (entries: Record<string, { pos: number; at: number }>): KeyValue => {
  const data = new Map([[RESUME_KEY, JSON.stringify(entries)]]);
  return { get: (k) => data.get(k) ?? null, set: (k, v) => void (v === null ? data.delete(k) : data.set(k, v)) };
};

describe("watching alone", () => {
  it("titles a file by its name and a link by the whole address, as on Windows", () => {
    expect(soloTitle({ kind: "file", file: file("Film (2020).mkv") })).toBe("Film (2020).mkv");
    expect(soloTitle({ kind: "url", url: "https://example.com/v/clip%20one.mp4?t=1" })).toBe("clip one.mp4");
    expect(soloTitle({ kind: "url", url: "https://example.com/?t=1" })).toBe("example.com");
  });

  it("keeps positions under the same key as a screen item, so a file resumes either way", () => {
    const src: SoloSource = { kind: "file", file: file("Episode 1.mp4") };
    const item: Item = { id: "i1", kind: "local", name: "Episode 1.mp4", duration: 1325.48 } as Item;
    expect(soloKey(src, 1325.48)).toBe(mediaKey(item));
    expect(soloKey(src, 1325.48)).toBe("Episode 1.mp4|1325");
    expect(soloKey(src, null)).toBe("Episode 1.mp4|");
    const link: Item = { id: "i2", kind: "url", name: "clip.mp4", duration: null, url: "https://example.com/clip.mp4" } as Item;
    expect(soloKey({ kind: "url", url: "https://example.com/clip.mp4" }, 30)).toBe(mediaKey(link));
  });

  it("takes a full http(s) link, written as the screen's link dialog writes it, and refuses YouTube", () => {
    expect(soloLink("")).toBeNull();
    expect(soloLink("   ")).toBeNull();
    expect(soloLink("example.com/clip.mp4")).toBeNull();
    expect(soloLink("ftp://example.com/clip.mp4")).toBeNull();
    expect(soloLink(" https://Example.com/a b.mp4")).toBeNull(); // a space inside isn't a link
    expect(soloLink(" https://Example.com/clip.mp4 ")).toEqual({ url: "https://example.com/clip.mp4" });
    expect(soloLink("http://example.com")).toEqual({ url: "http://example.com/" });
    expect(soloLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ error: YOUTUBE_ALONE });
    expect(soloLink("https://youtu.be/dQw4w9WgXcQ")).toEqual({ error: YOUTUBE_ALONE });
    expect(soloLink("dQw4w9WgXcQ")).toEqual({ error: YOUTUBE_ALONE });
  });

  it("plays the first video or audio file in natural order, with a subtitle file named after it", () => {
    expect(soloPick([])).toBeNull();
    expect(soloPick([file("notes.txt"), file("Film.srt")])).toBeNull();
    const pick = soloPick([file("Ep 10.mkv"), file("Ep 2.srt"), file("Ep 2.mkv"), file("Ep 10.srt")]);
    expect(pick?.file.name).toBe("Ep 2.mkv");
    expect(pick?.subtitle?.name).toBe("Ep 2.srt");
    expect(soloPick([file("song.flac")])).toMatchObject({ subtitle: null });
    expect(soloPick([file("recording", "video/webm")])?.file.name).toBe("recording"); // by the browser's type
    expect(soloPick([file("Film.mp4"), file("Film.en.vtt")])?.subtitle?.name).toBe("Film.en.vtt");
    expect(soloPick([file("Film.mp4"), file("Other.srt")])?.subtitle).toBeNull();
  });

  it("resumes at a saved position, but not one within 15 s of the end", () => {
    const kv = memory({ "a.mp4|600": { pos: 125.3, at: 1 }, "b.mp4|600": { pos: 590, at: 1 }, "c.mp4|600": { pos: 4, at: 1 } });
    expect(soloResume("a.mp4|600", 600, kv)).toBe(125.3);
    expect(soloResume("a.mp4|600", null, kv)).toBe(125.3);
    expect(soloResume("b.mp4|600", 600, kv)).toBeNull();
    expect(soloResume("c.mp4|600", 600, kv)).toBeNull(); // under 10 s isn't worth resuming
    expect(soloResume("nothing", 600, kv)).toBeNull();
  });

  it("says where it resumed in Windows' words", () => {
    expect(resumedNotice("2:05")).toBe("Resumed at 2:05 · Home restarts");
  });

  it("carries a file into a screen: added only to an empty playlist, always with open now; a link stays behind", () => {
    const f = file("Film.mp4");
    expect(carryIntoScreen({ kind: "file", file: f }, 0)).toEqual({ file: f, addToPlaylist: true, openNow: true });
    expect(carryIntoScreen({ kind: "file", file: f }, 3)).toEqual({ file: f, addToPlaylist: false, openNow: true });
    expect(carryIntoScreen({ kind: "url", url: "https://example.com/clip.mp4" }, 0)).toBeNull();
    expect(carryIntoScreen(null, 0)).toBeNull();
  });

  it("keeps every shortcut but next and previous", () => {
    const acts = (k: string) => soloShortcut(resolveShortcut(k, "other", false)!);
    for (const k of [" ", "k", "j", "l", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "m", "f", "Home"]) expect(acts(k)).toBe(true);
    expect(acts("n")).toBe(false);
    expect(acts("p")).toBe(false);
  });
});
