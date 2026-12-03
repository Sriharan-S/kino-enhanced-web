// This build's version and commit (C-20.7), and noticing a newer deployment while the page is open (C-20.4).
declare const __KINO_VERSION__: string;
declare const __KINO_COMMIT__: string;
declare const __KINO_BUILT__: string;

export const VERSION = __KINO_VERSION__;
export const COMMIT = __KINO_COMMIT__;
export const BUILT = __KINO_BUILT__;

/** How often an open page asks whether a newer build is out (and when the tab is shown again). */
export const UPDATE_CHECK_MS = 10 * 60_000;

/** Whether the deployed build differs from this one; false when it can't tell (offline, a dev build). */
export async function newerBuildOut(fetchImpl: typeof fetch = fetch, current = COMMIT): Promise<boolean> {
  if (current === "dev") return false;
  try {
    const res = await fetchImpl("/version.json", { cache: "no-store" });
    if (!res.ok) return false;
    const { commit } = (await res.json()) as { commit?: unknown };
    return typeof commit === "string" && commit !== "" && commit !== "dev" && commit !== current;
  } catch {
    return false;
  }
}

/** Calls `onNewer` once when a newer build is deployed. Never reloads by itself. Returns a stop function. */
export function watchForUpdates(onNewer: () => void): () => void {
  let stopped = false;
  const check = async () => {
    if (stopped || document.visibilityState !== "visible") return;
    if (await newerBuildOut()) {
      if (!stopped) onNewer();
      stop();
    }
  };
  const timer = setInterval(() => void check(), UPDATE_CHECK_MS);
  const onVisible = () => void check();
  document.addEventListener("visibilitychange", onVisible);
  const stop = () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
  return stop;
}
