// Picture settings (spec §16, roadmap C-16.1 to C-16.3, C-16.6): zoom with pan, aspect override and fit, on this device
// only. The <video> is sized and placed in its box from these, with object-fit: fill, so the aspect override stretches.
import { load, store } from "./net";

export const ASPECTS = ["original", "16:9", "4:3", "21:9", "2.35:1", "1:1"] as const;
export type Aspect = (typeof ASPECTS)[number];
export const FITS = ["fit", "fitWidth", "fitHeight", "stretch", "fill"] as const;
export type Fit = (typeof FITS)[number];

export interface ViewSettings {
  zoom: number; // 0.5–4
  panX: number; // -1–1, used when the picture is bigger than the box
  panY: number;
  aspect: Aspect;
  fit: Fit;
}

export const DEFAULT_VIEW: ViewSettings = Object.freeze({ zoom: 1, panX: 0, panY: 0, aspect: "original", fit: "fit" });

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampView(v: Partial<ViewSettings>): ViewSettings {
  return {
    zoom: clamp(Math.round((Number(v.zoom) || 1) * 20) / 20, 0.5, 4), // 5% steps
    panX: clamp(Number(v.panX) || 0, -1, 1),
    panY: clamp(Number(v.panY) || 0, -1, 1),
    aspect: ASPECTS.includes(v.aspect as Aspect) ? (v.aspect as Aspect) : "original",
    fit: FITS.includes(v.fit as Fit) ? (v.fit as Fit) : "fit",
  };
}

/** "16:9" → 1.777…; "original" → null. */
export function aspectRatio(a: Aspect): number | null {
  if (a === "original") return null;
  const [w, h] = a.split(":").map(Number);
  return w && h ? w / h : null;
}

export interface Box {
  width: number;
  height: number;
  left: number;
  top: number;
}

/**
 * Where the picture goes in a box of `w` × `h` px, for a video of `vw` × `vh` px (C-16.1 to C-16.3). Fit letterboxes, Fill
 * crops, Fit width and Fit height fill one side (so they letterbox or crop depending on the window's shape), Stretch fills
 * the box. Zoom scales the result; pan moves a picture bigger than the box by up to its overhang.
 */
export function pictureBox(w: number, h: number, vw: number, vh: number, view: ViewSettings): Box {
  const va = aspectRatio(view.aspect) ?? (vw > 0 && vh > 0 ? vw / vh : 16 / 9);
  let bw: number;
  let bh: number;
  switch (view.fit) {
    case "stretch":
      bw = w;
      bh = h;
      break;
    case "fill":
      bw = Math.max(w, h * va);
      bh = bw / va;
      break;
    case "fitWidth":
      bw = w;
      bh = w / va;
      break;
    case "fitHeight":
      bh = h;
      bw = h * va;
      break;
    default:
      bw = Math.min(w, h * va);
      bh = bw / va;
  }
  bw *= view.zoom;
  bh *= view.zoom;
  const overX = Math.max(0, (bw - w) / 2);
  const overY = Math.max(0, (bh - h) / 2);
  return { width: bw, height: bh, left: (w - bw) / 2 - view.panX * overX, top: (h - bh) / 2 - view.panY * overY };
}

// ---- Remembered on this device (C-16.6): defaults, and an override per file -------------------------------------

const DEFAULTS_KEY = "kino.view";
const FILE_KEY = (file: string) => `kino.view.file.${file}`;

const read = (key: string): ViewSettings | null => {
  try {
    const raw = load(key);
    return raw ? clampView(JSON.parse(raw) as Partial<ViewSettings>) : null;
  } catch {
    return null;
  }
};

/** The settings for a file: its own override, else the defaults. */
export function viewFor(file: string | null): { view: ViewSettings; perFile: boolean } {
  const own = file ? read(FILE_KEY(file)) : null;
  return own ? { view: own, perFile: true } : { view: read(DEFAULTS_KEY) ?? { ...DEFAULT_VIEW }, perFile: false };
}

/** Saves as the file's override when `perFile`, else as the defaults. */
export function saveView(file: string | null, view: ViewSettings, perFile: boolean) {
  if (perFile && file) store(FILE_KEY(file), JSON.stringify(view));
  else {
    store(DEFAULTS_KEY, JSON.stringify(view));
    if (file) store(FILE_KEY(file), null);
  }
}

/**
 * "Reset to defaults" (C-16.6): with an override for the file, the override goes and the defaults show again; without
 * one, the defaults themselves go back to Kino's. Returns what to show.
 */
export function resetView(file: string | null, perFile: boolean): ViewSettings {
  if (perFile && file) store(FILE_KEY(file), null);
  else store(DEFAULTS_KEY, null);
  return viewFor(file).view;
}

// ---- Volume (C-16.6): remembered on this device; mute is not ----------------------------------------------------

const VOLUME_KEY = "kino.volume";

export function savedVolume(): number {
  const n = Number(load(VOLUME_KEY) ?? "1");
  return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
}

export function saveVolume(volume: number) {
  store(VOLUME_KEY, volume >= 1 ? null : String(Math.round(volume * 100) / 100));
}
