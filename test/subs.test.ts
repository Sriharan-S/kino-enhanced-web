// Subtitles (C-17.3): SRT, WebVTT and ASS read into timed lines.
import { describe, expect, it } from "vitest";
import { cuesAt, matchesVideo, parseSubtitles, parseTime, subFormatOf } from "../src/core/subs";

describe("subtitles", () => {
  it("reads every time style", () => {
    expect(parseTime("00:01:02,345")).toBeCloseTo(62.345);
    expect(parseTime("01:02:03.5")).toBeCloseTo(3723.5);
    expect(parseTime("02:03.250")).toBeCloseTo(123.25); // WebVTT without hours
    expect(parseTime("0:00:05.42")).toBeCloseTo(5.42); // ASS centiseconds
    expect(parseTime("nope")).toBeNaN();
  });

  it("reads SRT, tags stripped and line breaks kept", () => {
    const srt =
      "1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nBye &amp; thanks\r\n";
    expect(parseSubtitles(srt, "srt")).toEqual([
      { start: 1, end: 2.5, text: "Hello\nthere" },
      { start: 3, end: 4, text: "Bye & thanks" },
    ]);
  });

  it("reads WebVTT, with cue settings and ids", () => {
    const vtt =
      "﻿WEBVTT\n\nintro\n00:01.000 --> 00:02.000 align:start position:10%\nFirst\n\n00:00:03.000 --> 00:00:04.000\n<v Bob>Second</v>\n";
    expect(parseSubtitles(vtt, "vtt").map((c) => c.text)).toEqual(["First", "Second"]);
  });

  it("reads ASS dialogue in its Format order, override tags dropped", () => {
    const ass = [
      "[Script Info]",
      "Title: test",
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:05.00,0:00:06.50,Default,,0,0,0,,{\\i1}Hi,{\\i0} you\\Nsecond line",
    ].join("\n");
    expect(parseSubtitles(ass, "ass")).toEqual([{ start: 5, end: 6.5, text: "Hi, you\nsecond line" }]);
  });

  it("finds the lines at a time, with the offset (positive = later)", () => {
    const cues = parseSubtitles("1\n00:00:10,000 --> 00:00:12,000\nLine\n", "srt");
    expect(cuesAt(cues, 11)).toHaveLength(1);
    expect(cuesAt(cues, 11, 2)).toHaveLength(0); // shown 2 s later: not yet
    expect(cuesAt(cues, 13, 2)).toHaveLength(1);
  });

  it("knows its formats and same-named files", () => {
    expect(subFormatOf("a.SRT")).toBe("srt");
    expect(subFormatOf("a.ssa")).toBe("ass");
    expect(subFormatOf("a.txt")).toBeNull();
    expect(matchesVideo("Film.srt", "Film.mkv")).toBe(true);
    expect(matchesVideo("Film.en.srt", "Film.mkv")).toBe(true);
    expect(matchesVideo("Other.srt", "Film.mkv")).toBe(false);
  });
});
