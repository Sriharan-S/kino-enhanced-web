// The colour and initial that mark a person in chat pop-ups, the same on every client (owner request 2026-12-08):
// a fixed palette, picked by a 32-bit FNV-1a hash of the viewer id.

export const CHAT_PALETTE = ["#CFBDFF", "#FFB1C8", "#FFB4A1", "#FFC774", "#C5E17A", "#7FDBB6", "#83CFFF", "#B9C8FF"] as const;

/** 32-bit FNV-1a over the string's UTF-16 code units (viewer ids are ASCII hex). */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The person's colour: index 0 for messages without a viewer id. */
export function chatColor(viewerId: string | null | undefined): string {
  return CHAT_PALETTE[viewerId ? fnv1a(viewerId) % CHAT_PALETTE.length : 0]!;
}

/** The first letter or digit of the name, upper-cased, or "?". */
export function chatInitial(name: string | null | undefined): string {
  const m = /[\p{L}\p{N}]/u.exec(name ?? "");
  return m ? m[0].toLocaleUpperCase() : "?";
}
