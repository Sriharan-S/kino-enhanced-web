// Taps on the video from a touch screen or a pen (C-12.8, wiki Reference-Player-Layout §12): a double tap (a second tap
// within 300 ms, close to the first) toggles fullscreen and doesn't play or pause. Since 2026-12-12 (owner) a single tap
// does nothing on the web: only the play button, Space, K and the media keys play or pause (C-12.14); in fullscreen a
// tap still brings hidden bars back, which the view does on any pointer down. A finger that moves, stays down, or is
// joined by a second one (a pinch) is not a tap. This is only fed touch and pen pointers; the mouse has double-click.

/** A second tap within this long after the first one lifts makes a double tap (Android's and Windows' timeout). */
export const DOUBLE_TAP_MS = 300;
/** A finger may wander this far (CSS px) and still tap. */
export const TAP_SLOP_PX = 16;
/** Held longer than this, it's a press, not a tap. */
export const TAP_MAX_MS = 500;
/** The two taps of a double tap are at most this far apart. */
export const DOUBLE_TAP_SLOP_PX = 48;

export interface TapEvents {
  doubleTap(): void;
}

interface Down {
  id: number;
  x: number;
  y: number;
  at: number;
}

export class TapDetector {
  private down: Down | null = null;
  /** Pointers on the screen now (a second one cancels the gesture). */
  private active = new Set<number>();
  private cancelled = false;
  /** The first tap of a possible double tap: where it was, and the timer after which it was only a single tap. */
  private pending: { x: number; y: number; timer: ReturnType<typeof setTimeout> | null } | null = null;

  constructor(
    private readonly on: TapEvents,
    private readonly now: () => number = () => performance.now(),
  ) {}

  pointerDown(id: number, x: number, y: number) {
    this.active.add(id);
    if (this.active.size > 1) {
      this.cancelled = true; // a pinch or a two-finger touch is no tap
      this.down = null;
      this.clearPending();
      return;
    }
    this.cancelled = false;
    this.down = { id, x, y, at: this.now() };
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
    if (this.cancelled || !d || d.id !== id || Math.hypot(x - d.x, y - d.y) > TAP_SLOP_PX || this.now() - d.at > TAP_MAX_MS) {
      this.clearPending();
      return;
    }
    const p = this.pending;
    if (p && Math.hypot(x - p.x, y - p.y) <= DOUBLE_TAP_SLOP_PX) {
      this.clearPending();
      this.on.doubleTap();
      return;
    }
    this.clearPending();
    const timer = setTimeout(() => (this.pending = null), DOUBLE_TAP_MS);
    this.pending = { x, y, timer };
  }

  /** The browser took the pointer (a scroll, a system gesture): no tap, and a first tap held for it is no double. */
  pointerCancel(id: number) {
    this.active.delete(id);
    if (this.down?.id === id) this.down = null;
    if (this.pending && !this.pending.timer) this.clearPending();
  }

  /** Forgets a waiting first tap (the view is going away). */
  dispose() {
    this.clearPending();
    this.down = null;
    this.active.clear();
  }

  /** Forgets the waiting first tap. */
  private clearPending() {
    const p = this.pending;
    if (!p) return;
    if (p.timer) clearTimeout(p.timer);
    this.pending = null;
  }
}
