// Player keyboard shortcuts (spec §15.4, roadmap C-12.7), the same rules as the Windows app's Core/Media/Shortcuts.cs:
// Space or K play/pause, ←/→ 5 s, J/L 10 s, ↑/↓ volume, M mute, F fullscreen, N/P next and previous, Home restart.
// They work whatever has focus except text entry; held toggles don't repeat (seeks and volume do).

/** What has keyboard focus, as far as shortcuts are concerned. */
export type ShortcutFocus =
  /** Nothing in particular: every shortcut applies. */
  | "other"
  /** Text entry or a drop-down: it takes every key. */
  | "text"
  /** A button, link, switch or tab: Space and Enter press it instead. */
  | "button"
  /** A list, menu, radio group or a slider other than the seek bar: it keeps arrows, Home, Space and Enter. */
  | "ownsArrows";

export type Shortcut =
  | { action: "none" } // a held toggle repeating: swallow it
  | { action: "togglePlay" | "volumeUp" | "volumeDown" | "toggleMute" | "toggleFullscreen" | "next" | "previous" | "restart" }
  | { action: "seek"; seconds: number };

/** Volume step for ↑/↓ (0–1 scale). */
export const VOLUME_STEP = 0.05;

const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", " ", "Enter"]);

/**
 * The shortcut for a key (`KeyboardEvent.key`), or null when it isn't one here and belongs to the focused element.
 * Esc is left to the browser, which leaves fullscreen by itself.
 */
export function resolveShortcut(key: string, focus: ShortcutFocus, repeat: boolean): Shortcut | null {
  if (focus === "text") return null;
  if (focus === "button" && (key === " " || key === "Enter")) return null;
  if (focus === "ownsArrows" && ARROWS.has(key)) return null;
  const toggle = (action: Exclude<Shortcut["action"], "none" | "seek">): Shortcut => (repeat ? { action: "none" } : { action });
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case " ":
    case "k":
      return toggle("togglePlay");
    case "ArrowLeft":
      return { action: "seek", seconds: -5 };
    case "ArrowRight":
      return { action: "seek", seconds: 5 };
    case "j":
      return { action: "seek", seconds: -10 };
    case "l":
      return { action: "seek", seconds: 10 };
    case "ArrowUp":
      return { action: "volumeUp" };
    case "ArrowDown":
      return { action: "volumeDown" };
    case "m":
      return toggle("toggleMute");
    case "f":
      return toggle("toggleFullscreen");
    case "n":
      return toggle("next");
    case "p":
      return toggle("previous");
    case "Home":
      return toggle("restart");
    default:
      return null;
  }
}

/** Classifies the focused element (the event target) for {@link resolveShortcut}. */
export function focusKind(el: Element | null, seekBar: Element | null): ShortcutFocus {
  if (!el) return "other";
  if (el.closest("textarea, select, [contenteditable]:not([contenteditable=false])")) return "text";
  const input = el.closest("input");
  if (input) {
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    if (type === "range") return input === seekBar ? "other" : "ownsArrows";
    if (["checkbox", "radio", "button", "submit", "reset", "color", "file"].includes(type))
      return type === "radio" ? "ownsArrows" : "button";
    return "text";
  }
  if (el.closest("[role=listbox], [role=option], [role=menu], [role=radiogroup], [role=slider]")) return "ownsArrows";
  if (el.closest("button, a[href], summary, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=tab], [role=switch]"))
    return "button";
  return "other";
}
