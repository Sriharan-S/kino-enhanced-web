// Taps on the video from a touch screen or a pen (C-12.8, wiki Reference-Player-Layout §12, Android's `videoTaps`): one
// tap plays or pauses once no second tap follows within 300 ms; a double tap toggles fullscreen and doesn't play or
// pause. A finger that moves, stays down, or is joined by a second one (a pinch) is not a tap. The mouse keeps the
// click and double-click handling it always had; this is only fed touch and pen pointers.

/** A second tap within this long after the first one lifts makes a double tap (Android's and Windows' timeout). */
export const DOUBLE_TAP_MS = 300;
/** A finger may wander this far (CSS px) and still tap. */
export const TAP_SLOP_PX = 16;
/** Held longer than this, it's a press, not a tap. */
export const TAP_MAX_MS = 500;
/** The two taps of a double tap are at most this far apart. */
export const DOUBLE_TAP_SLOP_PX = 48;

export interface TapEvents {
  /** One tap, `DOUBLE_TAP_MS` after it lifted. `woke`: the bars were hidden when it went down (it only shows them). */
  tap(woke: boolean): void;
  doubleTap(): void;
}

interface Down {
  id: number;
  x: number;
  y: number;
  at: number;
  woke: boolean;
}

export class TapDetector {
  private down: Down | null = null;
  /** Pointers on the screen now (a second one cancels the gesture). */
  private active = new Set<number>();
  private cancelled = false;
  /** The first tap of a possible double tap: where it was, and the timer that makes it a single tap. */
  private pending: { x: number; y: number; woke: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null;

  constructor(
    private readonly on: TapEvents,
    private readonly now: () => number = () => performance.now(),
  ) {}

  pointerDown(id: number, x: number, y: number, woke = false) {
    this.active.add(id);
    if (this.active.size > 1) {
      this.cancelled = true; // a pinch or a two-finger touch is no tap
      this.down = null;
      this.clearPending(false);
      return;
    }
    this.cancelled = false;
    this.down = { id, x, y, at: this.now(), woke };
    // A second finger down in time holds the first tap until this one lifts (as Compose): no single tap meanwhile.
    if (this.pending?.timer) {
      clearTimeout(this.pending.timer);
      this.pending.timer = null;
    }
  }

  pointerMove(id: number, x: number, y: number) {
    const d = this.down;
    if (d && d.id === id && Math.hypot(x - d.x, y - d.y) > TAP_SLOP_PX) this.down = null;
  }

  pointerUp(id: number, x: number, y: number) {
    this.active.delete(id);
    const d = this.down;
    this.down = null;
    if (this.cancelled || !d || d.id !== id) {
      this.clearPending(true);
      return;
    }
    if (Math.hypot(x - d.x, y - d.y) > TAP_SLOP_PX || this.now() - d.at > TAP_MAX_MS) {
      this.clearPending(true); // the first tap still counts on its own
      return;
    }
    const p = this.pending;
    if (p && Math.hypot(x - p.x, y - p.y) <= DOUBLE_TAP_SLOP_PX) {
      this.clearPending(false);
      this.on.doubleTap();
      return;
    }
    this.clearPending(true);
    const woke = d.woke;
    const timer = setTimeout(() => {
      this.pending = null;
      this.on.tap(woke);
    }, DOUBLE_TAP_MS);
    this.pending = { x, y, woke, timer };
  }

  /** The browser took the pointer (a scroll, a system gesture): no tap; a first tap held for it counts on its own. */
  pointerCancel(id: number) {
    this.active.delete(id);
    if (this.down?.id === id) this.down = null;
    if (this.pending && !this.pending.timer) this.clearPending(true);
  }

  /** Drops a waiting tap without acting on it (the view is going away). */
  dispose() {
    this.clearPending(false);
    this.down = null;
    this.active.clear();
  }

  /** Ends the waiting first tap: acted on now (`fire`), or dropped. */
  private clearPending(fire: boolean) {
    const p = this.pending;
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    this.pending = null;
    if (fire) this.on.tap(p.woke);
  }
}
