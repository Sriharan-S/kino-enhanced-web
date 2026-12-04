// Light, dark or the system's choice (C-23.3.1): stored on this device, applied as data-theme on <html>, which
// tokens.css reads. Dark is Kino's default when the system doesn't say.
import { load, store } from "../core/net";

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "kino.theme";

export function savedTheme(): ThemeChoice {
  const v = load(KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function applyTheme(choice: ThemeChoice): void {
  if (choice === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
}

export function setTheme(choice: ThemeChoice): void {
  store(KEY, choice === "system" ? null : choice);
  applyTheme(choice);
}

/** The next choice for the theme button: system → light → dark → system. */
export const nextTheme = (c: ThemeChoice): ThemeChoice => (c === "system" ? "light" : c === "light" ? "dark" : "system");

export const THEME_NAMES: Record<ThemeChoice, string> = { system: "Follow the system", light: "Light", dark: "Dark" };
