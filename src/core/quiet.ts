// Quieting someone's chat, on this device only (roadmap C-18.9, C-18.10). Nothing is sent: the theatre and the person
// don't know.
// - "mute": their messages and GIFs still appear in the Chat tab, but never pop up over the video.
// - "hide": their messages, GIFs and reactions aren't shown at all; the viewers list shows them as hidden, and undoes it.
// Remembered per screen, by viewer id (stable for a device in a screen).
import { load, store } from "./net";

export type Quiet = "mute" | "hide";

export class ChatQuiet {
  private map = new Map<string, Quiet>();
  private key = "";
  private listeners = new Set<() => void>();

  /** Loads what this device chose in this screen. */
  useScreen(screenId: string) {
    this.key = `kino.quiet.${screenId}`;
    this.map.clear();
    try {
      const raw = JSON.parse(load(this.key) ?? "{}") as Record<string, unknown>;
      for (const [id, q] of Object.entries(raw)) if (q === "mute" || q === "hide") this.map.set(id, q);
    } catch {
      // nothing remembered
    }
    this.emit();
  }

  of(viewerId: string | null | undefined): Quiet | null {
    return viewerId ? (this.map.get(viewerId) ?? null) : null;
  }
  /** No pop-ups from them (muted or hidden). */
  silenced(viewerId: string | null | undefined) {
    return this.of(viewerId) !== null;
  }
  hidden(viewerId: string | null | undefined) {
    return this.of(viewerId) === "hide";
  }

  set(viewerId: string, q: Quiet | null) {
    if (q) this.map.set(viewerId, q);
    else this.map.delete(viewerId);
    if (this.key) store(this.key, this.map.size ? JSON.stringify(Object.fromEntries(this.map)) : null);
    this.emit();
  }

  /** Shows everyone hidden here again (they may have left, so their row isn't in the viewers list). */
  showAllHidden() {
    for (const [id, q] of [...this.map]) if (q === "hide") this.map.delete(id);
    if (this.key) store(this.key, this.map.size ? JSON.stringify(Object.fromEntries(this.map)) : null);
    this.emit();
  }

  on(l: () => void) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
  private emit() {
    for (const l of [...this.listeners]) l();
  }
}
