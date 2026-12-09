// Chapters (C-12.12): read from Matroska and from MP4's chpl box, marked where Windows marks them, and named in the
// seek preview.
import { describe, expect, it } from "vitest";
import { writeMkv } from "../scripts/mkv-writer.mjs";
import { chapterAt, chapterMarks, parseChpl } from "../src/core/chapters";
import { probeMedia, type ReadAt } from "../src/core/formats";
import { readMkvHeader } from "../src/core/mkv";
import { previewText } from "../src/ui/ScreenView";

const reader =
  (b: Uint8Array): ReadAt =>
  async (offset, length) =>
    b.slice(offset, Math.min(b.length, offset + length));

const u32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const box = (type: string, ...body: number[][]) => {
  const data = body.flat();
  return [...u32(data.length + 8), ...[...type].map((c) => c.charCodeAt(0)), ...data];
};
const chplEntry = (seconds: number, title: string) => {
  const t = seconds * 1e7;
  const name = [...new TextEncoder().encode(title)];
  return [...u32(Math.floor(t / 2 ** 32)), ...u32(t >>> 0), name.length, ...name];
};

describe("chapters (C-12.12)", () => {
  it("reads MP4's Nero chpl box (version 1, 100 ns units) from moov/udta", async () => {
    const chpl = box("chpl", [1, 0, 0, 0], [0, 0, 0, 0], [3], chplEntry(0, "Opening"), chplEntry(95.5, "Chase"), chplEntry(300, "Végé"));
    const file = Uint8Array.from([
      ...box(
        "ftyp",
        [..."isom"].map((c) => c.charCodeAt(0)),
        u32(0),
      ),
      ...box("moov", box("udta", chpl)),
    ]);
    const info = await probeMedia(reader(file), file.length);
    expect(info.chapters).toEqual([
      { time: 0, title: "Opening" },
      { time: 95.5, title: "Chase" },
      { time: 300, title: "Végé" },
    ]);
    // Version 0 has no reserved word.
    expect(parseChpl(Uint8Array.from([0, 0, 0, 0, 1, ...chplEntry(12, "Only")]))).toEqual([{ time: 12, title: "Only" }]);
    expect(parseChpl(Uint8Array.of(1, 0))).toEqual([]);
  });

  it("reads Matroska chapters: the default edition, hidden ones left out, sorted", async () => {
    const file = writeMkv({
      tracks: [{ number: 1, type: 2, codec: "A_OPUS" }],
      clusters: [{ time: 0, blocks: [{ track: 1, rel: 0, key: true, data: Uint8Array.of(0xfc) }] }],
      editions: [
        { chapters: [{ ms: 0, title: "Other edition" }] },
        {
          isDefault: true,
          chapters: [
            { ms: 600_000, title: "Part two" },
            { ms: 0, title: "Part one" },
            { ms: 30_000, title: "Secret", hidden: true },
          ],
        },
      ],
    });
    const h = await readMkvHeader(reader(file), file.length);
    expect(h.chapters).toEqual([
      { time: 0, title: "Part one" },
      { time: 600, title: "Part two" },
    ]);
  });

  it("marks chapters except at the very start and end; the preview names the chapter", () => {
    const chapters = [
      { time: 0, title: "Intro" },
      { time: 0.4, title: "Too early" },
      { time: 61, title: "" },
      { time: 120, title: "End credits" },
      { time: 179.8, title: "Too late" },
    ];
    expect(chapterMarks(chapters, 180).map((c) => c.time)).toEqual([61, 120]);
    expect(chapterMarks(chapters, null)).toEqual([]);
    expect(chapterAt(chapters, 30)).toBe("Too early");
    expect(chapterAt(chapters, 90)).toBeNull(); // an untitled chapter
    expect(previewText(125, chapters)).toBe("00:02:05 · End credits");
    expect(previewText(90, chapters)).toBe("00:01:30");
    expect(previewText(90, [])).toBe("00:01:30");
  });
});
