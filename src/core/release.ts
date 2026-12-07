// What is on before the viewer chooses (C-20.8). Production shows only the media, the controls and the interactions;
// the diagnosis aids (the sync readout's drift and speed numbers) are off until turned on in Picture and sound. The
// diagnostics log (C-19.8) is recorded either way.

/** Production defaults, from 2026-12-07 (owner decision, with Windows 0.2.0). */
export const PRODUCTION_DEFAULTS: boolean = true;

/** Where the viewer's choice is kept: "1" shown, "0" hidden; missing until chosen. */
export const SYNC_DETAILS_KEY = "kino.syncDetails";

/** Whether the sync details show: the viewer's choice, else the release's default. */
export function syncDetailsShown(stored: string | null, production = PRODUCTION_DEFAULTS): boolean {
  return stored === "1" ? true : stored === "0" ? false : !production;
}
