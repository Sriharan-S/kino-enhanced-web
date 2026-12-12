// Touch taps on the video (C-12.8): a double tap is fullscreen only; since 2026-12-12 a single tap does nothing (C-12.14:
// only the play button, Space, K and the media keys play or pause). Moves, long presses and pinches are no taps.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOUBLE_TAP_MS, TAP_MAX_MS, TAP_SLOP_PX, TapDetector } from "../src/core/taps";

let log: string[];
let t: TapDetector;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  log = [];
  t = new TapDetector({ doubleTap: () => log.push("double") });
});
afterEach(() => {
  t.dispose();
  vi.useRealTimers();
});

/** A quick tap at (x, y): down, 60 ms, up. */
async function tap(x = 100, y = 100, id = 1) {
  t.pointerDown(id, x, y);
  await vi.advanceTimersByTimeAsync(60);
  t.pointerUp(id, x, y);
}

describe("touch taps on the video (C-12.8)", () => {
  it("one tap does nothing: no play or pause (C-12.14)", async () => {
    await tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
  });

  it("a double tap is fullscreen only", async () => {
    await tap();
    await vi.advanceTimersByTimeAsync(150);
    await tap(110, 95);
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(["double"]);
  });

  it("a second finger down in time holds the first tap even if it lifts after the timeout", async () => {
    await tap();
    await vi.advanceTimersByTimeAsync(250);
    t.pointerDown(2, 100, 100);
    await vi.advanceTimersByTimeAsync(200); // past 300 ms since the first lifted
    expect(log).toEqual([]);
    t.pointerUp(2, 100, 100);
    expect(log).toEqual(["double"]);
  });

  it("two taps far apart, or slower than the timeout, are no double tap", async () => {
    await tap(50, 50);
    await vi.advanceTimersByTimeAsync(100);
    await tap(400, 300);
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS + 50);
    await tap();
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS + 50);
    await tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
  });

  it("a drag, a long press or a pinch never makes half of a double tap", async () => {
    for (const first of ["drag", "long", "pinch"]) {
      if (first === "drag") {
        t.pointerDown(1, 100, 100);
        t.pointerMove(1, 100 + TAP_SLOP_PX + 1, 100);
        t.pointerMove(1, 100, 100); // back where it started: still a drag
        t.pointerUp(1, 100, 100);
      } else if (first === "long") {
        t.pointerDown(1, 100, 100);
        await vi.advanceTimersByTimeAsync(TAP_MAX_MS + 1);
        t.pointerUp(1, 100, 100);
      } else {
        t.pointerDown(1, 100, 100);
        t.pointerDown(2, 200, 200);
        t.pointerUp(2, 200, 200);
        t.pointerUp(1, 100, 100);
      }
      await tap();
      await vi.advanceTimersByTimeAsync(1000);
      expect(log, first).toEqual([]);
    }
  });

  it("a small wobble is still a tap, so two of them are a double tap", async () => {
    t.pointerDown(1, 100, 100);
    t.pointerMove(1, 100 + TAP_SLOP_PX - 2, 102);
    t.pointerUp(1, 100 + TAP_SLOP_PX - 2, 102);
    await vi.advanceTimersByTimeAsync(100);
    await tap(105, 100);
    expect(log).toEqual(["double"]);
  });

  it("a cancelled pointer (the browser scrolls) is no tap, and drops a held first tap", async () => {
    t.pointerDown(1, 100, 100);
    t.pointerCancel(1);
    await tap();
    await vi.advanceTimersByTimeAsync(100);
    t.pointerDown(2, 100, 100);
    t.pointerCancel(2);
    await tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
  });

  it("a waiting first tap is forgotten when the view goes", async () => {
    await tap();
    t.dispose();
    await tap();
    expect(log).toEqual([]);
  });
});
