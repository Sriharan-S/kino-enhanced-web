// The viewer's subtitle choice per item (C-17.9), with embedded tracks (C-17.4): kept per item, checked against what
// still exists, and with no choice yet the file's forced or default text track (as libmpv picks on Windows).
import { describe, expect, it } from "vitest";
import { effectiveSubChoice, type EmbeddedTrack, subOffsetName, type SubChoice, withChoice } from "../src/core/subChoice";

const track = (number: number, flags: Partial<EmbeddedTrack> = {}): EmbeddedTrack => ({
  number,
  label: `Track ${number}`,
  isDefault: false,
  forced: false,
  ...flags,
});

describe("subtitle choice per item (C-17.9)", () => {
  it("is kept per item: choosing for one leaves the others", () => {
    let all: Record<string, SubChoice> = {};
    all = withChoice(all, "i1", { kind: "shared", id: "s1" });
    all = withChoice(all, "i2", { kind: "own", name: "Film.srt", cues: [] });
    all = withChoice(all, "i1", { kind: "off" });
    expect(all).toEqual({ i1: { kind: "off" }, i2: { kind: "own", name: "Film.srt", cues: [] } });
  });

  it("a shared file that was unshared is Off; one still shared stays", () => {
    expect(effectiveSubChoice({ kind: "shared", id: "s1" }, ["s1", "s2"], [])).toEqual({ kind: "shared", id: "s1" });
    expect(effectiveSubChoice({ kind: "shared", id: "s9" }, ["s1"], [track(3, { isDefault: true })])).toEqual({ kind: "off" });
  });

  it("with no choice yet: the forced track, else the default one, else Off", () => {
    expect(effectiveSubChoice(undefined, [], [])).toEqual({ kind: "off" });
    expect(effectiveSubChoice(undefined, [], [track(3), track(4)])).toEqual({ kind: "off" });
    expect(effectiveSubChoice(undefined, [], [track(3, { isDefault: true }), track(4)])).toMatchObject({ kind: "embedded", track: 3 });
    expect(effectiveSubChoice(undefined, [], [track(3, { isDefault: true }), track(4, { forced: true })])).toMatchObject({
      kind: "embedded",
      track: 4,
    });
  });

  it("an explicit choice wins over the default, Off included; a track the file lacks falls back", () => {
    const tracks = [track(3, { isDefault: true }), track(5)];
    expect(effectiveSubChoice({ kind: "off" }, [], tracks)).toEqual({ kind: "off" });
    expect(effectiveSubChoice({ kind: "embedded", track: 5, label: "x" }, [], tracks)).toMatchObject({ track: 5 });
    expect(effectiveSubChoice({ kind: "embedded", track: 9, label: "x" }, [], tracks)).toMatchObject({ track: 3 });
    expect(effectiveSubChoice({ kind: "embedded", track: 9, label: "x" }, [], [])).toEqual({ kind: "off" });
  });

  it("the timing offset is kept per subtitle file: a file's name, a shared file's name, or the video and track", () => {
    const shared = (id: string) => (id === "s1" ? "Shared.en.srt" : null);
    expect(subOffsetName({ kind: "own", name: "Mine.srt", cues: [] }, shared, "Film.mkv")).toBe("Mine.srt");
    expect(subOffsetName({ kind: "shared", id: "s1" }, shared, "Film.mkv")).toBe("Shared.en.srt");
    expect(subOffsetName({ kind: "embedded", track: 3, label: "English" }, shared, "Film.mkv")).toBe("Film.mkv#3");
    expect(subOffsetName({ kind: "off" }, shared, "Film.mkv")).toBeNull();
  });
});
