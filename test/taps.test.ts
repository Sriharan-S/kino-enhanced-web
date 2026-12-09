// Touch taps on the video (C-12.8): one tap plays or pauses after the double-tap timeout, a double tap is fullscreen
// only, and moves, long presses and pinches are no taps.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOUBLE_TAP_MS, TAP_MAX_MS, TAP_SLOP_PX, TapDetector } from "../src/core/taps";

let log: string[];
let t: TapDetector;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  log = [];
  t = new TapDetector({ tap: (woke) => log.push(woke ? "tap (woke)" : "tap"), doubleTap: () => log.push("double") });
});
afterEach(() => {
  t.dispose();
  vi.useRealTimers();
});

/** A quick tap at (x, y): down, 60 ms, up. */
async function tap(x = 100, y = 100, id = 1, woke = false) {
  t.pointerDown(id, x, y, woke);
  await vi.advanceTimersByTimeAsync(60);
  t.pointerUp(id, x, y);
}

describe("touch taps on the video (C-12.8)", () => {
  it("one tap acts once no second tap follows", async () => {
    await tap();
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS - 1);
    expect(log).toEqual([]); // it might still be a double tap
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(["tap"]);
  });

  it("a double tap is fullscreen only: no play or pause", async () => {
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

  it("two taps far apart are two taps, not a double", async () => {
    await tap(50, 50);
    await vi.advanceTimersByTimeAsync(100);
    await tap(400, 300);
    expect(log).toEqual(["tap"]); // the first one at once
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS);
    expect(log).toEqual(["tap", "tap"]);
  });

  it("two taps slower than the timeout are two taps", async () => {
    await tap();
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS + 50);
    await tap();
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS);
    expect(log).toEqual(["tap", "tap"]);
  });

  it("a drag, a long press and a pinch are no taps", async () => {
    t.pointerDown(1, 100, 100);
    t.pointerMove(1, 100 + TAP_SLOP_PX + 1, 100);
    t.pointerMove(1, 100, 100); // back where it started: still a drag
    t.pointerUp(1, 100, 100);
    t.pointerDown(1, 100, 100);
    await vi.advanceTimersByTimeAsync(TAP_MAX_MS + 1);
    t.pointerUp(1, 100, 100);
    t.pointerDown(1, 100, 100);
    t.pointerDown(2, 200, 200);
    t.pointerUp(2, 200, 200);
    t.pointerUp(1, 100, 100);
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
  });

  it("a small wobble is still a tap", async () => {
    t.pointerDown(1, 100, 100);
    t.pointerMove(1, 100 + TAP_SLOP_PX - 2, 102);
    t.pointerUp(1, 100 + TAP_SLOP_PX - 2, 102);
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS);
    expect(log).toEqual(["tap"]);
  });

  it("a tap that went down while the bars were hidden says so (it only brings them back)", async () => {
    await tap(100, 100, 1, true);
    await vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS);
    expect(log).toEqual(["tap (woke)"]);
  });

  it("a cancelled pointer (the browser scrolls) is no tap; a held first tap then counts on its own", async () => {
    t.pointerDown(1, 100, 100);
    t.pointerCancel(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
    await tap();
    await vi.advanceTimersByTimeAsync(100);
    t.pointerDown(2, 100, 100);
    t.pointerCancel(2);
    expect(log).toEqual(["tap"]);
  });

  it("a waiting tap is dropped when the view goes", async () => {
    await tap();
    t.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual([]);
  });
});
