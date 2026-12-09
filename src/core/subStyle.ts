// The look of subtitles and their timing offset (spec §17.4, C-17.10, C-17.11): local to this device, the same
// settings and choices as Kino for Windows (wiki Reference-Subtitles-View-and-Storage §1.5, §1.6), drawn by Kino over
// the picture. Pure, so it is unit tested; the panel and the layer are in ui/Subtitles.tsx.

export const SUB_FONTS = ["Default", "Segoe UI", "Arial", "Verdana", "Tahoma", "Georgia", "Consolas", "Comic Sans MS"] as const;
export type SubFont = (typeof SUB_FONTS)[number];

/** Windows' colours (`SubtitleStyle.cs`), with their labels. */
export const SUB_COLOURS = [
  ["White", "#FFFFFF"],
  ["Yellow", "#FFE34D"],
  ["Cyan", "#7FE8FF"],
  ["Green", "#8CF08C"],
  ["Pink", "#FF9EDB"],
] as const;
export const OUTLINE_COLOURS = [
  ["Black", "#000000"],
  ["Dark grey", "#404040"],
  ["Navy", "#1A2A5A"],
  ["White", "#FFFFFF"],
] as const;

export interface SubStyle {
  font: SubFont;
  /** `#RRGGBB`, one of `SUB_COLOURS`. */
  colour: string;
  /** % of the default size, 50–250. */
  size: number;
  /** Outline width in CSS px at the default size, 0–8 in 0.5 steps (Windows' range). */
  outline: number;
  /** `#RRGGBB`, one of `OUTLINE_COLOURS`. */
  outlineColour: string;
  /** A box behind the lines instead of the outline. */
  background: boolean;
  /** The box's opacity, 0–1. */
  boxOpacity: number;
  /** 0 = top of the picture, 100 = bottom (Windows' `sub-pos`). */
  position: number;
}

export const DEFAULT_SUB_STYLE: SubStyle = Object.freeze({
  font: "Default",
  colour: "#FFFFFF",
  size: 100,
  outline: 2,
  outlineColour: "#000000",
  background: false,
  boxOpacity: 0.65,
  position: 100,
});

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const oneOf = (v: unknown, list: readonly (readonly [string, string])[], fallback: string) =>
  typeof v === "string" && list.some(([, hex]) => hex === v.toUpperCase()) ? v.toUpperCase() : fallback;

/**
 * A stored style, checked: anything out of range or unknown falls back to the default. Reads the old web form
 * `{ size, colour: "white" | "yellow", background }` too.
 */
export function parseSubStyle(raw: unknown): SubStyle {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SUB_STYLE };
  const v = raw as Record<string, unknown>;
  const colour =
    v.colour === "yellow" ? "#FFE34D" : v.colour === "white" ? "#FFFFFF" : oneOf(v.colour, SUB_COLOURS, DEFAULT_SUB_STYLE.colour);
  return {
    font: SUB_FONTS.includes(v.font as SubFont) ? (v.font as SubFont) : DEFAULT_SUB_STYLE.font,
    colour,
    size: Math.round(clamp(num(v.size, 100), 50, 250) / 10) * 10,
    outline: Math.round(clamp(num(v.outline, DEFAULT_SUB_STYLE.outline), 0, 8) * 2) / 2,
    outlineColour: oneOf(v.outlineColour, OUTLINE_COLOURS, DEFAULT_SUB_STYLE.outlineColour),
    background: v.background === true,
    boxOpacity: Math.round(clamp(num(v.boxOpacity, DEFAULT_SUB_STYLE.boxOpacity), 0, 1) * 100) / 100,
    position: Math.round(clamp(num(v.position, 100), 0, 100)),
  };
}

const FONT_STACKS: Record<SubFont, string> = {
  Default: "inherit",
  "Segoe UI": '"Segoe UI", system-ui, sans-serif',
  Arial: "Arial, Helvetica, sans-serif",
  Verdana: "Verdana, Geneva, sans-serif",
  Tahoma: "Tahoma, Verdana, sans-serif",
  Georgia: "Georgia, serif",
  Consolas: 'Consolas, "Cascadia Mono", Menlo, monospace',
  "Comic Sans MS": '"Comic Sans MS", "Comic Sans", cursive',
};

const hexA = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alpha})`;
};

/**
 * The outline as text shadows: copies of the text pushed `width` px out in 16 directions, so it reads as a solid
 * edge in every browser (a stroke would eat into the letters). Width 0: no outline, only a soft shadow.
 */
export function outlineShadow(width: number, colour: string): string {
  if (width <= 0) return `1px 1px 2px ${hexA(colour, 0.8)}`;
  const parts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 2 * Math.PI;
    const x = +(Math.cos(a) * width).toFixed(2);
    const y = +(Math.sin(a) * width).toFixed(2);
    parts.push(`${x}px ${y}px 0 ${colour}`);
  }
  return parts.join(", ");
}

/** The CSS for the lines' text in this style (the size is a factor of the layer's base size). */
export function subTextCss(s: SubStyle): {
  fontFamily: string;
  color: string;
  fontScale: number;
  textShadow: string;
  background: string;
} {
  return {
    fontFamily: FONT_STACKS[s.font],
    color: s.colour,
    fontScale: s.size / 100,
    textShadow: s.background ? "none" : outlineShadow(s.outline, s.outlineColour),
    background: s.background ? hexA("#000000", s.boxOpacity) : "transparent",
  };
}

// ---- Timing offset (C-17.10) --------------------------------------------------------------------------------------

/** ±10 s in 100 ms steps (spec §17.4). */
export const MAX_SUB_OFFSET = 10;

/** An offset as it is kept: clamped to ±10 s and rounded to 0.1 s; anything unreadable is 0. */
export function clampSubOffset(seconds: unknown): number {
  const n = typeof seconds === "string" ? Number(seconds) : seconds;
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  const r = Math.round(clamp(n, -MAX_SUB_OFFSET, MAX_SUB_OFFSET) * 10) / 10;
  return r === 0 ? 0 : r; // no -0
}

/** "+1.5 s", "−0.3 s", "0.0 s". */
export const formatSubOffset = (s: number) => `${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s).toFixed(1)} s`;
