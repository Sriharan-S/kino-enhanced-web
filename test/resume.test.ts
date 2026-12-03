// Resume positions (C-13.21): the saving rules.
import { describe, expect, it } from "vitest";
import { forgetPosition, type KeyValue, MAX_ENTRIES, mediaKey, RESUME_KEY, resumePosition, savePosition } from "../src/core/resume";

const memory = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => (v === null ? data.delete(k) : data.set(k, v)) };
};

describe("resume positions", () => {
  it("saves a position, ignores one under 10 s, and forgets one near the end", () => {
    const kv = memory();
    savePosition("a", 5, 600, 1, kv);
    expect(resumePosition("a", kv)).toBeNull();
    savePosition("a", 125.34, 600, 2, kv);
    expect(resumePosition("a", kv)).toBe(125.3);
    savePosition("a", 590, 600, 3, kv); // within 15 s of the end: finished
    expect(resumePosition("a", kv)).toBeNull();
    expect(kv.data.has(RESUME_KEY)).toBe(false);
  });

  it("keeps at most 500, dropping the oldest", () => {
    const kv = memory();
    for (let i = 0; i <= MAX_ENTRIES; i++) savePosition(`f${i}`, 60, null, i, kv);
    expect(resumePosition("f0", kv)).toBeNull();
    expect(resumePosition("f1", kv)).toBe(60);
    expect(resumePosition(`f${MAX_ENTRIES}`, kv)).toBe(60);
  });

  it("forgets on request, and survives bad data", () => {
    const kv = memory();
    savePosition("a", 30, null, 1, kv);
    forgetPosition("a", kv);
    expect(resumePosition("a", kv)).toBeNull();
    kv.set(RESUME_KEY, "not json");
    expect(resumePosition("a", kv)).toBeNull();
    savePosition("b", 30, null, 1, kv);
    expect(resumePosition("b", kv)).toBe(30);
  });

  it("keys files by name and length, links by address", () => {
    expect(mediaKey({ id: "1", kind: "local", name: "Film.mkv", duration: 5400.4 })).toBe("Film.mkv|5400");
    expect(mediaKey({ id: "2", kind: "url", name: "x", duration: null, url: "https://e.com/v.mp4" })).toBe("https://e.com/v.mp4");
  });
});
