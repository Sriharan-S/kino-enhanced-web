// Picture settings (C-16.1 to C-16.3): where the picture goes for each fit, aspect, zoom and pan; and what is
// remembered (C-16.6): the defaults, an override per file, Reset, and the volume.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  aspectRatio,
  clampView,
  DEFAULT_VIEW,
  pictureBox,
  resetView,
  savedVolume,
  saveView,
  saveVolume,
  viewFor,
  type ViewSettings,
} from "../src/core/view";

const view = (v: Partial<ViewSettings>) => ({ ...DEFAULT_VIEW, ...v });
const near = (box: { width: number; height: number; left: number; top: number }, w: number, h: number, l: number, t: number) => {
  expect(box.width).toBeCloseTo(w, 3);
  expect(box.height).toBeCloseTo(h, 3);
  expect(box.left).toBeCloseTo(l, 3);
  expect(box.top).toBeCloseTo(t, 3);
};

describe("picture settings", () => {
  // A 1600 × 900 box (16:9) and a 2.4:1 film (1920 × 800).
  it("fits with letterbox, fills with a crop, and stretches", () => {
    near(pictureBox(1600, 900, 1920, 800, view({})), 1600, 666.667, 0, 116.667);
    near(pictureBox(1600, 900, 1920, 800, view({ fit: "fill" })), 2160, 900, -280, 0);
    near(pictureBox(1600, 900, 1920, 800, view({ fit: "stretch" })), 1600, 900, 0, 0);
  });

  it("fit width and fit height fill one side: letterbox or crop by the window's shape", () => {
    near(pictureBox(1600, 900, 1920, 800, view({ fit: "fitWidth" })), 1600, 666.667, 0, 116.667); // wide film: letterbox
    near(pictureBox(1600, 900, 1920, 800, view({ fit: "fitHeight" })), 2160, 900, -280, 0); // wide film: crop the sides
  });

  it("overrides the aspect", () => {
    near(pictureBox(1600, 900, 1920, 800, view({ aspect: "4:3" })), 1200, 900, 200, 0);
    expect(aspectRatio("2.35:1")).toBeCloseTo(2.35);
    expect(aspectRatio("original")).toBeNull();
  });

  it("zooms around the centre and pans by up to the overhang", () => {
    near(pictureBox(1600, 900, 1600, 900, view({ zoom: 2 })), 3200, 1800, -800, -450);
    near(pictureBox(1600, 900, 1600, 900, view({ zoom: 2, panX: 1, panY: -1 })), 3200, 1800, -1600, 0);
    near(pictureBox(1600, 900, 1600, 900, view({ zoom: 0.5, panX: 1 })), 800, 450, 400, 225); // smaller: no pan
  });

  it("clamps settings to their ranges, in 5% zoom steps", () => {
    expect(clampView({ zoom: 9, panX: -3, aspect: "3:2" as never, fit: "zoom" as never })).toEqual({
      zoom: 4,
      panX: -1,
      panY: 0,
      aspect: "original",
      fit: "fit",
    });
    expect(clampView({ zoom: 1.234 }).zoom).toBe(1.25);
  });
});

describe("remembered on this device (C-16.6)", () => {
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

  it("a change goes to the defaults, and every file without its own shows them", () => {
    expect(viewFor("A|90")).toEqual({ view: DEFAULT_VIEW, perFile: false });
    saveView("A|90", view({ fit: "fill" }), false);
    expect(viewFor("A|90").view.fit).toBe("fill");
    expect(viewFor("B|60")).toEqual({ view: view({ fit: "fill" }), perFile: false });
  });

  it("an override for one file; unticking makes its settings the defaults and drops it", () => {
    saveView("A|90", view({ zoom: 2 }), true);
    expect(viewFor("A|90")).toEqual({ view: view({ zoom: 2 }), perFile: true });
    expect(viewFor("B|60").view.zoom).toBe(1);
    saveView("A|90", view({ zoom: 1.5 }), false);
    expect(mem.has("kino.view.file.A|90")).toBe(false);
    expect(viewFor("B|60").view.zoom).toBe(1.5);
  });

  it("Reset: an override goes first (the defaults show), then the defaults go back to Kino's", () => {
    saveView(null, view({ aspect: "4:3" }), false);
    saveView("A|90", view({ zoom: 3 }), true);
    expect(resetView("A|90", true)).toEqual(view({ aspect: "4:3" }));
    expect(resetView("A|90", false)).toEqual(DEFAULT_VIEW);
    expect(mem.size).toBe(0);
  });

  it("stored settings are checked on read; the volume is kept, 100% isn't stored", () => {
    mem.set("kino.view", JSON.stringify({ zoom: 99, fit: "nonsense", aspect: "16:9" }));
    expect(viewFor(null).view).toMatchObject({ zoom: 4, fit: "fit", aspect: "16:9" });
    mem.set("kino.view", "{broken");
    expect(viewFor(null).view).toEqual(DEFAULT_VIEW);
    saveVolume(0.456);
    expect(savedVolume()).toBe(0.46);
    saveVolume(1);
    expect(mem.has("kino.volume")).toBe(false);
    expect(savedVolume()).toBe(1);
    mem.set("kino.volume", "7");
    expect(savedVolume()).toBe(1);
  });
});
