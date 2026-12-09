// Subtitle formats, encodings, style and timing offset (C-17.3, C-17.10, C-17.11): one test per format, the text
// decoding rule, Windows' style settings and ranges, and the offset kept per subtitle file (±10 s in 0.1 s steps).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeSubtitles, parseSubtitles } from "../src/core/subs";
import {
  clampSubOffset,
  DEFAULT_SUB_STYLE,
  formatSubOffset,
  outlineShadow,
  parseSubStyle,
  SUB_COLOURS,
  subTextCss,
} from "../src/core/subStyle";
import { loadSubOffset, loadSubStyle, saveSubOffset, saveSubStyle } from "../src/ui/Subtitles";

describe("each subtitle format (C-17.3)", () => {
  it("SRT: numbered blocks, comma milliseconds, tags and entities, blank-line separated", () => {
    const srt = [
      "1",
      "00:00:01,000 --> 00:00:02,000",
      '<font color="#ff0000">Red</font> &lt;b&gt;',
      "",
      "2",
      "00:01:00,250 --> 00:01:01,000",
      "Two",
      "lines",
      "",
      "3",
      "00:01:05,000 --> 00:01:04,000",
      "ends before it starts: dropped",
      "",
    ].join("\n");
    expect(parseSubtitles(srt, "srt")).toEqual([
      { start: 1, end: 2, text: "Red <b>" },
      { start: 60.25, end: 61, text: "Two\nlines" },
    ]);
  });

  it("WebVTT: header, NOTE and STYLE blocks skipped, hours optional, settings dropped, voice tags removed", () => {
    const vtt = [
      "WEBVTT - a title",
      "",
      "NOTE a comment",
      "",
      "STYLE",
      "::cue { color: red }",
      "",
      "cue-1",
      "00:05.000 --> 00:06.500 line:0 align:start",
      "<v.loud Ann>Hello</v> <c.yellow>there</c>",
      "",
      "01:00:00.000 --> 01:00:01.000",
      "An hour in",
    ].join("\n");
    expect(parseSubtitles(vtt, "vtt")).toEqual([
      { start: 5, end: 6.5, text: "Hello there" },
      { start: 3600, end: 3601, text: "An hour in" },
    ]);
  });

  it("ASS: Format order, commas in the text, line breaks, hard spaces; comments and drawings left out", () => {
    const ass = [
      "[Script Info]",
      "ScriptType: v4.00+",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname, Fontsize",
      "Style: Default,Arial,20",
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Comment: 0,0:00:00.00,0:00:09.00,Default,,0,0,0,,not shown",
      "Dialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\an8}One, two\\Nthree\\hfour",
      "Dialogue: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}",
      "Dialogue: 0,0:00:06.00,0:00:07.00,Default,,0,0,0,,Before {\\p1}m 0 0 l 1 1{\\p0}after",
    ].join("\n");
    expect(parseSubtitles(ass, "ass")).toEqual([
      { start: 1.5, end: 3, text: "One, two\nthree four" },
      { start: 6, end: 7, text: "Before after" },
    ]);
  });

  it("SSA (v4): its own Format line, with Marked, is read the same way", () => {
    const ssa = [
      "[Script Info]",
      "ScriptType: v4.00",
      "",
      "[V4 Styles]",
      "Format: Name, Fontname, Fontsize, PrimaryColour",
      "Style: Default,Tahoma,24,16777215",
      "",
      "[Events]",
      "Format: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: Marked=0,0:00:10.00,0:00:12.25,Default,NTP,0000,0000,0000,!Effect,Old style",
    ].join("\r\n");
    expect(parseSubtitles(ssa, "ass")).toEqual([{ start: 10, end: 12.25, text: "Old style" }]);
  });
});

describe("subtitle text encodings", () => {
  const srt = (text: string) => `1\n00:00:01,000 --> 00:00:02,000\n${text}\n`;
  it("UTF-8, with or without a byte-order mark", () => {
    const bytes = new TextEncoder().encode(srt("Ça va, Zoë?"));
    expect(decodeSubtitles(bytes)).toContain("Ça va, Zoë?");
    expect(decodeSubtitles(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes])).startsWith("1\n")).toBe(true);
  });
  it("UTF-16 by its byte-order mark", () => {
    const text = srt("日本語");
    const le = new Uint8Array(2 + text.length * 2);
    le.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) new DataView(le.buffer).setUint16(2 + i * 2, text.charCodeAt(i), true);
    expect(decodeSubtitles(le)).toBe(text);
    const be = new Uint8Array(le.length);
    be.set([0xfe, 0xff]);
    for (let i = 0; i < text.length; i++) new DataView(be.buffer).setUint16(2 + i * 2, text.charCodeAt(i), false);
    expect(decodeSubtitles(be)).toBe(text);
  });
  it("Windows-1252 when the bytes aren't UTF-8", () => {
    const latin = new Uint8Array([...new TextEncoder().encode("Caf"), 0xe9, 0x20, 0x93, 0x6f, 0x6b, 0x94]); // Café "ok"
    expect(decodeSubtitles(latin)).toBe("Café “ok”");
  });
});

describe("subtitle style (C-17.11)", () => {
  it("defaults as Windows: white, outline 2 in black, no box, at the bottom", () => {
    expect(parseSubStyle(null)).toEqual(DEFAULT_SUB_STYLE);
    expect(DEFAULT_SUB_STYLE).toMatchObject({ colour: "#FFFFFF", outlineColour: "#000000", background: false, position: 100 });
  });

  it("keeps every setting in its range and options", () => {
    const s = parseSubStyle({
      font: "Georgia",
      colour: "#7fe8ff",
      size: 999,
      outline: 3.3,
      outlineColour: "#1A2A5A",
      background: true,
      boxOpacity: 1.7,
      position: -4,
    });
    expect(s).toEqual({
      font: "Georgia",
      colour: "#7FE8FF",
      size: 250,
      outline: 3.5,
      outlineColour: "#1A2A5A",
      background: true,
      boxOpacity: 1,
      position: 0,
    });
    expect(parseSubStyle({ font: "Wingdings", colour: "#123456", outlineColour: "red", outline: -1, size: 10 })).toMatchObject({
      font: "Default",
      colour: "#FFFFFF",
      outlineColour: "#000000",
      outline: 0,
      size: 50,
    });
    expect(SUB_COLOURS.map(([label]) => label)).toEqual(["White", "Yellow", "Cyan", "Green", "Pink"]);
  });

  it("reads the old web form ({ colour: 'yellow' })", () => {
    expect(parseSubStyle({ size: 120, colour: "yellow", background: true })).toMatchObject({
      size: 120,
      colour: "#FFE34D",
      background: true,
      boxOpacity: 0.65,
    });
  });

  it("draws the outline in its colour and width, or the box instead", () => {
    const shadow = outlineShadow(2, "#404040");
    expect(shadow.split(", ")).toHaveLength(16);
    expect(shadow).toContain("2px 0px 0 #404040");
    expect(shadow).toContain("0px 2px 0 #404040");
    expect(outlineShadow(0, "#000000")).toBe("1px 1px 2px rgb(0 0 0 / 0.8)");
    const boxed = subTextCss({ ...DEFAULT_SUB_STYLE, background: true, boxOpacity: 0.4 });
    expect(boxed).toMatchObject({ textShadow: "none", background: "rgb(0 0 0 / 0.4)" });
    expect(subTextCss({ ...DEFAULT_SUB_STYLE, size: 150, font: "Consolas" })).toMatchObject({
      fontScale: 1.5,
      background: "transparent",
    });
    expect(subTextCss({ ...DEFAULT_SUB_STYLE, font: "Consolas" }).fontFamily).toMatch(/^Consolas, .*monospace$/);
  });
});

describe("subtitle timing offset (C-17.10)", () => {
  let mem: Map<string, string>;
  beforeEach(() => {
    mem = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, String(v)),
      removeItem: (k: string) => void mem.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is ±10 s in 0.1 s steps", () => {
    expect(clampSubOffset(0.1 + 0.2)).toBe(0.3);
    expect(clampSubOffset(12)).toBe(10);
    expect(clampSubOffset(-10.04)).toBe(-10);
    expect(clampSubOffset(-0.04)).toBe(0);
    expect(Object.is(clampSubOffset(-0.04), -0)).toBe(false);
    expect(clampSubOffset("2.55")).toBe(2.6);
    expect(clampSubOffset("x")).toBe(0);
    expect(clampSubOffset(null)).toBe(0);
    expect([formatSubOffset(1.5), formatSubOffset(-0.3), formatSubOffset(0)]).toEqual(["+1.5 s", "−0.3 s", "0.0 s"]);
  });

  it("is kept per subtitle file on this device, and 0 is not stored", () => {
    saveSubOffset("Film.en.srt", 1.25);
    saveSubOffset("Film.fr.srt", -30);
    expect(loadSubOffset("Film.en.srt")).toBe(1.3);
    expect(loadSubOffset("Film.fr.srt")).toBe(-10);
    expect(loadSubOffset("Other.srt")).toBe(0);
    saveSubOffset("Film.en.srt", 0);
    expect(mem.has("kino.subOffset.Film.en.srt")).toBe(false);
    mem.set("kino.subOffset.Bad.srt", "99");
    expect(loadSubOffset("Bad.srt")).toBe(10); // checked on read too
  });

  it("the style is kept on this device and checked on read", () => {
    saveSubStyle({ ...DEFAULT_SUB_STYLE, colour: "#8CF08C", position: 40 });
    expect(loadSubStyle()).toMatchObject({ colour: "#8CF08C", position: 40 });
    mem.set("kino.subStyle", "{broken");
    expect(loadSubStyle()).toEqual(DEFAULT_SUB_STYLE);
  });
});
