import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeviceIdentity } from "../core/identity";
import { normaliseCode, parseInvite } from "../core/media";
import { load, loadTheatres, storageWorks, type TheatreApi, type TheatreEntry, TheatreError, TheatreNetwork, store } from "../core/net";
import type { CreateScreenRequest, ResolveResponse } from "../core/protocol";
import { ScreenSession } from "../core/session";
import { carryIntoScreen, type SoloSource, soloPick } from "../core/solo";
import { Html5Playback } from "../player/html5";
import { SoloPlayer } from "../player/solo";
import { PlaybackSwitch } from "../player/switch";
import { YouTubePlayback } from "../player/youtube";
import { TabPresence } from "../core/tabs";
import { watchForUpdates } from "../core/version";
import { AboutDialog } from "./About";
import { describeError, Dialog } from "./common";
import { Lobby } from "./Lobby";
import { ScreenView } from "./ScreenView";
import { NOT_MEDIA, SoloView } from "./SoloView";

const NAME_KEY = "kino.name";
const MEMBER_KEY = "kino.member";
const profile = new URLSearchParams(location.search).get("profile") ?? "default";
const tabs = new TabPresence(profile);
const STORAGE_BLOCKED =
  "This browser is blocking storage for this site, so Kino can't remember you: you'll join as a new viewer each time, " +
  "and your name and settings won't be kept. Allow site data for this site to fix it.";

/** Screens this browser has joined before: the theatre remembers members, so no password is needed again. */
function isMember(screenId: string) {
  try {
    return (JSON.parse(load(MEMBER_KEY) ?? "[]") as string[]).includes(screenId);
  } catch {
    return false;
  }
}
function rememberMember(screenId: string) {
  try {
    const list = (JSON.parse(load(MEMBER_KEY) ?? "[]") as string[]).filter((s) => s !== screenId);
    store(MEMBER_KEY, JSON.stringify([screenId, ...list].slice(0, 100)));
  } catch {
    store(MEMBER_KEY, JSON.stringify([screenId]));
  }
}

type Pending =
  | { kind: "name"; then: (name: string) => void }
  | { kind: "password"; api: TheatreApi; screen: ResolveResponse; error: string | null }
  | { kind: "otherTab"; screen: string; then: () => void }
  | null;

export function App() {
  const [network, setNetwork] = useState<TheatreNetwork | null>(null);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [name, setName] = useState(() => load(NAME_KEY) ?? "");
  const [session, setSession] = useState<{ s: ScreenSession; theatre: TheatreEntry } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(() => (storageWorks() ? null : STORAGE_BLOCKED));
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const video = useMemo(() => {
    const v = document.createElement("video");
    v.playsInline = true;
    v.preload = "auto";
    return v;
  }, []);
  // The <video> for files and links, the YouTube player for YouTube items (C-14.5).
  const playback = useMemo(() => new PlaybackSwitch(new Html5Playback(video), new YouTubePlayback()), [video]);
  const handledHash = useRef(false);
  // Watching alone (C-13.22): the open file or link, and whether its player is shown (else the lobby is).
  const soloRef = useRef<SoloPlayer | null>(null);
  const [solo, setSoloState] = useState<SoloPlayer | null>(null);
  const [soloShown, setSoloShown] = useState(false);
  const setSolo = useCallback((p: SoloPlayer | null) => {
    if (soloRef.current !== p) soloRef.current?.dispose();
    soloRef.current = p;
    setSoloState(p);
    setSoloShown(!!p);
  }, []);
  const [carry, setCarry] = useState<ReturnType<typeof carryIntoScreen>>(null);

  // The address bar names the current screen, also after a new code (C-6.10), so a reload rejoins it.
  useEffect(() => {
    if (!session) return;
    const { s, theatre } = session;
    const sync = () => {
      const hash = `#${theatre.id}/${s.code}`;
      if (s.code && location.hash !== hash) history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
    };
    sync();
    return s.changed.on(sync);
  }, [session]);

  useEffect(() => {
    void (async () => {
      const [{ theatres }, id] = await Promise.all([loadTheatres(), DeviceIdentity.loadOrCreate(profile)]);
      setNetwork(new TheatreNetwork(theatres));
      setIdentity(id);
    })();
  }, []);

  // A newer build was deployed while this page is open (C-20.4): offer a reload, never do it unasked.
  useEffect(() => watchForUpdates(() => setUpdateReady(true)), []);

  // This tab's screen, for other tabs that are about to join one (WEB-3.P1).
  useEffect(() => {
    if (!session) return;
    const { s } = session;
    const sync = () => tabs.setScreen(s.screen?.name ?? s.code ?? "a screen");
    sync();
    const off = s.changed.on(sync);
    return () => {
      off();
      tabs.setScreen(null);
    };
  }, [session]);

  const withName = useCallback(
    (then: (n: string) => void) => {
      const go = (n: string) =>
        // One profile is one device: joining here would take the seat of another tab that is in a screen.
        void tabs.otherTabScreen().then((other) => {
          if (other) setPending({ kind: "otherTab", screen: other, then: () => then(n) });
          else then(n);
        });
      if (name.trim()) go(name.trim());
      else setPending({ kind: "name", then: go });
    },
    [name],
  );

  const enter = useCallback(
    (s: ScreenSession, theatre: TheatreEntry) => {
      // Something open alone: a file goes with you into the screen (a link doesn't), and the player alone closes.
      setCarry(carryIntoScreen(soloRef.current?.source ?? null, s.playlist.length));
      setSolo(null);
      setSession({ s, theatre });
      setMessage(null);
    },
    [setSolo],
  );

  const openAlone = useCallback(
    (source: SoloSource, subtitle: File | null = null) => {
      soloRef.current?.dispose(); // first: it empties the <video>
      setSolo(new SoloPlayer(source, playback, subtitle)); // its view starts it once the <video> is on the page
      setMessage(null);
    },
    [playback, setSolo],
  );
  /** Plays the first video or audio file alone; false when there is none. */
  const openFilesAlone = useCallback(
    (files: File[]) => {
      const pick = soloPick(files);
      if (pick) openAlone({ kind: "file", file: pick.file }, pick.subtitle);
      return !!pick;
    },
    [openAlone],
  );
  const openFromLobby = useCallback((files: File[]) => void (openFilesAlone(files) || setMessage(NOT_MEDIA)), [openFilesAlone]);

  const joinResolved = useCallback(
    (api: TheatreApi, screen: ResolveResponse, password: string | null) =>
      withName(async (displayName) => {
        if (!identity) return;
        if (screen.requiresPassword && password === null && !isMember(screen.screenId)) {
          setPending({ kind: "password", api, screen, error: null });
          return;
        }
        setBusy(`Joining ${screen.name}…`);
        try {
          const s = await ScreenSession.joinResolved(api, identity, playback, screen, displayName, password);
          rememberMember(screen.screenId);
          setPending(null);
          enter(s, api.theatre);
        } catch (e) {
          const code = e instanceof TheatreError ? e.code : null;
          if (code === "wrong_password" || (code === null && screen.requiresPassword && password === null)) {
            setPending({ kind: "password", api, screen, error: password === null ? null : "Wrong password." });
          } else {
            setPending(null);
            setMessage(describeError(code, e instanceof Error ? e.message : String(e)));
          }
        } finally {
          setBusy(null);
        }
      }),
    [identity, playback, withName, enter],
  );

  const joinCode = useCallback(
    async (raw: string, theatreId?: string) => {
      if (!network) return;
      const code = normaliseCode(raw);
      if (!/^[0-9A-HJKMNP-TV-Z]{6}$/.test(code)) {
        setMessage("Screen codes are 6 letters and digits.");
        return;
      }
      setBusy(`Looking for ${code}…`);
      try {
        const api = theatreId ? network.api(theatreId) : undefined;
        let found: { api: TheatreApi; screen: ResolveResponse } | null = null;
        if (api) {
          const screen = await api.resolve(code).catch(() => null);
          found = screen ? { api, screen } : null;
        }
        if (!found) {
          const r = await network.resolve(code);
          found = r.found;
          if (!found) {
            setMessage(
              r.unreachable > 0
                ? `No screen ${code} found. ${r.unreachable} theatre${r.unreachable > 1 ? "s" : ""} didn't answer; try again in a moment.`
                : `No screen with code ${code}.`,
            );
            return;
          }
        }
        setBusy(null);
        joinResolved(found.api, found.screen, null);
      } finally {
        setBusy(null);
      }
    },
    [network, joinResolved],
  );

  const create = useCallback(
    (theatre: TheatreApi, req: CreateScreenRequest) =>
      withName(async (displayName) => {
        if (!identity) return;
        setBusy("Creating your screen…");
        try {
          const { session: s, created } = await ScreenSession.create(theatre, identity, playback, req, displayName);
          rememberMember(created.screenId);
          enter(s, theatre.theatre);
        } catch (e) {
          setMessage(describeError(e instanceof TheatreError ? e.code : null, e instanceof Error ? e.message : String(e)));
        } finally {
          setBusy(null);
        }
      }),
    [identity, playback, withName, enter],
  );

  const leave = useCallback(
    (reason?: string) => {
      session?.s.dispose();
      setSession(null);
      setCarry(null); // offered once; not again in a later screen
      const said = session?.s.finalMessage;
      if (reason) setMessage(said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}.` : describeError(reason, reason));
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    },
    [session],
  );

  // Invite in the address (#aurora/7K3QXM): join it once everything is ready.
  useEffect(() => {
    if (!network || !identity || handledHash.current) return;
    handledHash.current = true;
    const invite = parseInvite(location.hash);
    if (invite) void joinCode(invite.code, invite.theatreId);
  }, [network, identity, joinCode]);

  useEffect(() => {
    const onHash = () => {
      const invite = parseInvite(location.hash);
      if (invite && !session) void joinCode(invite.code, invite.theatreId);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [joinCode, session]);

  // Closing the tab frees the seat at once. A page the browser kept and brings back (back/forward cache) starts again,
  // and the address rejoins the screen it was in (WEB-5.P1).
  useEffect(() => {
    const onHide = () => session?.s.dispose();
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && session) location.reload();
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
    };
  }, [session]);

  const saveName = (n: string) => {
    const clean = n.trim().slice(0, 32);
    setName(clean);
    store(NAME_KEY, clean);
    return clean;
  };

  return (
    <>
      {session ? (
        <ScreenView
          key={sessionKey(session.s)}
          session={session.s}
          theatre={session.theatre}
          playback={playback}
          onLeave={leave}
          carry={carry}
          onRename={() => setPending({ kind: "name", then: (n) => void session.s.setName(n) })}
        />
      ) : solo && soloShown ? (
        <SoloView solo={solo} playback={playback} onLobby={() => setSoloShown(false)} onOpenFiles={openFilesAlone} />
      ) : (
        <Lobby
          network={network}
          name={name}
          onRename={() => setPending({ kind: "name", then: () => {} })}
          onJoin={(api, screen) => joinResolved(api, screen, null)}
          onJoinCode={(text) => {
            // A pasted invite link joins that screen on that theatre; a typed code ignores spaces and dashes (C-6.2).
            const invite = parseInvite(text);
            if (invite) void joinCode(invite.code, invite.theatreId);
            else void joinCode(text); // spaces and dashes are dropped by normaliseCode
          }}
          onCreate={create}
          message={message}
          onDismissMessage={() => setMessage(null)}
          onAbout={() => setAboutOpen(true)}
          alone={solo ? { title: solo.title, file: solo.source.kind === "file" } : null}
          onOpenAlone={openFromLobby}
          onPlayLink={(url) => openAlone({ kind: "url", url })}
          onBackToVideo={() => setSoloShown(true)}
          onCloseAlone={() => setSolo(null)}
        />
      )}

      {updateReady && (
        <div className="update-bar card" role="status">
          <span>A new version of Kino is out.</span>
          <button
            className="btn small primary"
            onClick={() => {
              session?.s.dispose(); // the address rejoins the screen after the reload
              location.reload();
            }}
          >
            Reload
          </button>
          <button className="btn small ghost" onClick={() => setUpdateReady(false)}>
            Later
          </button>
        </div>
      )}

      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}

      {pending?.kind === "otherTab" && (
        <Dialog title="Kino is open in another tab" onClose={() => setPending(null)}>
          <p>
            Another tab of this browser is in <strong>{pending.screen}</strong>. This browser counts as one viewer, so joining here takes
            that tab out of it.
          </p>
          <p className="muted small">
            To be a second viewer from this browser, open Kino with <span className="mono">?profile=2</span> at the end of the address.
          </p>
          <div className="actions">
            <button className="btn" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={() => {
                const then = pending.then;
                setPending(null);
                then();
              }}
            >
              Use this tab
            </button>
          </div>
        </Dialog>
      )}

      {busy && (
        <div className="backdrop">
          <div className="dialog card">
            <p>{busy}</p>
          </div>
        </div>
      )}

      {pending?.kind === "name" && (
        <NameDialog
          initial={name}
          onCancel={() => setPending(null)}
          onSave={(n) => {
            const clean = saveName(n);
            const then = pending.then;
            setPending(null);
            then(clean);
          }}
        />
      )}

      {pending?.kind === "password" && (
        <PasswordDialog
          screenName={pending.screen.name}
          error={pending.error}
          onCancel={() => setPending(null)}
          onSubmit={(pw) => joinResolved(pending.api, pending.screen, pw)}
        />
      )}
    </>
  );
}

function NameDialog({ initial, onSave, onCancel }: { initial: string; onSave: (n: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const ok = value.trim().length > 0;
  return (
    <Dialog title="Your name" onClose={onCancel}>
      <p className="muted small">Shown to others in the screen. Up to 32 characters.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSave(value);
        }}
      >
        <input className="input" value={value} maxLength={32} onChange={(e) => setValue(e.target.value)} placeholder="Name" />
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function PasswordDialog({
  screenName,
  error,
  onSubmit,
  onCancel,
}: {
  screenName: string;
  error: string | null;
  onSubmit: (pw: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState("");
  return (
    <Dialog title={`Join ${screenName}`} onClose={onCancel}>
      <p className="muted small">This screen is private. Enter its password.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value) onSubmit(value);
        }}
      >
        <input
          className="input"
          type="password"
          value={value}
          maxLength={128}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Password"
        />
        {error && <p className="error-text small">{error}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" disabled={!value}>
            Join
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A stable React key per session: the code can change ("New code") without the player being remounted. */
const sessionKeys = new WeakMap<ScreenSession, number>();
let nextSessionKey = 0;
function sessionKey(s: ScreenSession): number {
  let k = sessionKeys.get(s);
  if (k === undefined) sessionKeys.set(s, (k = ++nextSessionKey));
  return k;
}
