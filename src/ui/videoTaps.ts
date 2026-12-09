// Touch and pen taps on the picture (C-12.8), for a screen and for a file alone: pointer handlers for the picture's box
// that feed core/taps.ts. Mouse pointers are left alone: the box's click and double-click handlers keep them, and the
// click a browser sends after a tap is recognised (`fromTouch`) and ignored there, so a tap isn't acted on twice.
import { useEffect, useMemo, useRef } from "react";
import { TapDetector } from "../core/taps";

/** How long after a touch lifts a click is taken to be the browser's copy of it (it follows at once, or after 300 ms). */
const TOUCH_CLICK_MS = 800;

export interface VideoTapOptions {
  /** Whether the pointer went down on the picture itself (not a button, banner or overlay over it). */
  onPicture: (target: EventTarget) => boolean;
  /** Whether the bars are hidden in fullscreen right now: a tap then only brings them back. */
  barsHidden: () => boolean;
  tap: () => void;
  doubleTap: () => void;
}

export function useVideoTaps(opts: VideoTapOptions) {
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const lastTouch = useRef(-Infinity);
  const detector = useMemo(
    () =>
      new TapDetector({
        tap: (woke) => !woke && latest.current.tap(),
        doubleTap: () => latest.current.doubleTap(),
      }),
    [],
  );
  useEffect(() => () => detector.dispose(), [detector]);

  return useMemo(() => {
    const isTouch = (e: React.PointerEvent) => e.pointerType === "touch" || e.pointerType === "pen";
    return {
      handlers: {
        onPointerDown: (e: React.PointerEvent) => {
          if (!isTouch(e)) return;
          lastTouch.current = performance.now();
          if (latest.current.onPicture(e.target)) detector.pointerDown(e.pointerId, e.clientX, e.clientY, latest.current.barsHidden());
          else detector.pointerCancel(e.pointerId);
        },
        onPointerMove: (e: React.PointerEvent) => isTouch(e) && detector.pointerMove(e.pointerId, e.clientX, e.clientY),
        onPointerUp: (e: React.PointerEvent) => {
          if (!isTouch(e)) return;
          lastTouch.current = performance.now();
          detector.pointerUp(e.pointerId, e.clientX, e.clientY);
        },
        onPointerCancel: (e: React.PointerEvent) => isTouch(e) && detector.pointerCancel(e.pointerId),
      },
      /** A click or double-click that a tap made (the taps handle those), not the mouse. */
      fromTouch: (e: React.MouseEvent) => {
        const type = (e.nativeEvent as PointerEvent).pointerType;
        if (type === "touch" || type === "pen") return true;
        if (type === "mouse") return false;
        return performance.now() - lastTouch.current < TOUCH_CLICK_MS; // browsers whose click isn't a PointerEvent
      },
    };
  }, [detector]);
}
