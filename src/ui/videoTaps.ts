// Touch and pen taps on the picture (C-12.8), for a screen and for a file alone: pointer handlers for the picture's box
// that feed core/taps.ts, so a double tap toggles fullscreen. Mouse pointers are left alone: the box's double-click
// handler keeps them, and the double-click a browser sends after a double tap is recognised (`fromTouch`) and ignored
// there, so it isn't acted on twice. A single tap or click plays or pauses nothing (C-12.14, owner 2026-12-12).
import { useEffect, useMemo, useRef } from "react";
import { TapDetector } from "../core/taps";

/** How long after a touch lifts a click is taken to be the browser's copy of it (it follows at once, or after 300 ms). */
const TOUCH_CLICK_MS = 800;

export interface VideoTapOptions {
  /** Whether the pointer went down on the picture itself (not a button, banner or overlay over it). */
  onPicture: (target: EventTarget) => boolean;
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
          if (latest.current.onPicture(e.target)) detector.pointerDown(e.pointerId, e.clientX, e.clientY);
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
      /** A double-click that a double tap made (the taps handle those), not the mouse. */
      fromTouch: (e: React.MouseEvent) => {
        const type = (e.nativeEvent as PointerEvent).pointerType;
        if (type === "touch" || type === "pen") return true;
        if (type === "mouse") return false;
        return performance.now() - lastTouch.current < TOUCH_CLICK_MS; // browsers whose click isn't a PointerEvent
      },
    };
  }, [detector]);
}
