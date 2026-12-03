// What is on before the viewer chooses (C-20.8). For the final production release only the media, the controls and the
// interactions are on; the diagnosis aids (the sync readout's drift and speed numbers) are off until turned on in
// Picture and sound. Until then they stay on, for testing. The diagnostics log (C-19.8) is recorded either way.

/** Set to true for the final production release (owner decision, 2026-12-03). */
export const PRODUCTION_DEFAULTS: boolean = false;

/** Where the viewer's choice is kept: "1" shown, "0" hidden; missing until chosen. */
export const SYNC_DETAILS_KEY = "kino.syncDetails";

/** Whether the sync details show: the viewer's choice, else the release's default. */
export function syncDetailsShown(stored: string | null, production = PRODUCTION_DEFAULTS): boolean {
  return stored === "1" ? true : stored === "0" ? false : !production;
}
