import { type ReactNode, useEffect, useReducer, useRef } from "react";

/** Re-renders whenever the emitter fires. */
export function useSubscribe(emitter: { on(cb: () => void): () => void }) {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => emitter.on(bump), [emitter]);
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input, select, button.primary")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="dialog card" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

/**
 * Light dismiss for a popover (Picture and sound, Subtitles): Escape, or a press anywhere outside the elements marked
 * `data-pop={key}` (the popover and the button that opens it), closes it. Opening another popover or a dialog is such
 * a press, so only one is ever open.
 */
export function useLightDismiss(open: boolean, key: string, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(`[data-pop="${key}"]`)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, key, onClose]);
}

/** Player time labels: hh:mm:ss, the same as the Windows app (C-12.12). */
export function clockTime(seconds: number | null | undefined): string {
  const s = seconds === null || seconds === undefined || !Number.isFinite(seconds) ? 0 : Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

export function formatTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "--:--";
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Plain-language text for theatre error codes. */
export function describeError(code: string | null | undefined, fallback: string): string {
  // The session ends with this after the reconnect window (the same sentence as Windows).
  if (code?.startsWith("couldn't reconnect")) return "The connection to the screen dropped and couldn't be restored within a minute.";
  switch (code) {
    case "wrong_password":
      return "Wrong password.";
    case "full":
      return "This screen is full.";
    case "banned":
      return "You can't join this screen.";
    case "not_found":
      return "That screen doesn't exist (any more).";
    case "closed":
      return "The screen has closed.";
    case "kicked":
      return "You were removed from the screen.";
    case "replaced":
      return "You joined this screen from another tab or device.";
    case "update_required":
      return "This theatre needs a newer version of Kino. Reload the page.";
    case "rate_limited":
      return fallback || "Too many attempts. Try again in a minute.";
    case "forbidden":
      return fallback || "You don't have permission to do that.";
    default:
      return fallback;
  }
}

/** A yes/no question with a danger-styled confirm button. */
export function ConfirmDialog(props: { title: string; text: string; confirm: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Dialog title={props.title} onClose={props.onCancel}>
      <p>{props.text}</p>
      <div className="actions">
        <button type="button" className="btn" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary danger-fill"
          onClick={() => {
            props.onConfirm();
            props.onCancel();
          }}
        >
          {props.confirm}
        </button>
      </div>
    </Dialog>
  );
}
