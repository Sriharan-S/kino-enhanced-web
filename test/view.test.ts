// Picture settings (C-16.1 to C-16.3): where the picture goes for each fit, aspect, zoom and pan.
import { describe, expect, it } from "vitest";
import { aspectRatio, clampView, DEFAULT_VIEW, pictureBox, type ViewSettings } from "../src/core/view";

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
