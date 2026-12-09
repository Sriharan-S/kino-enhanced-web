import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyLobbyQuery,
  type LobbyQuery,
  type LobbySort,
  mergeLobbies,
  type TheatreApi,
  type TheatreLobby,
  type TheatreNetwork,
  TheatreNetwork as Net,
  probeProblem,
  type TheatreProbe,
} from "../core/net";
import type { CreateScreenRequest, LobbyScreen, ResolveResponse } from "../core/protocol";
import { LobbyRefresher } from "../core/lobbyRefresh";
import { Dialog } from "./common";
import { Icon } from "./Icon";
import { nextTheme, savedTheme, setTheme, THEME_NAMES, type ThemeChoice } from "./theme";
import { droppedFiles } from "./ScreenView";
import { pickMediaFile, PlayLinkDialog } from "./SoloView";

interface Props {
  network: TheatreNetwork | null;
  name: string;
  onRename: () => void;
  onJoin: (api: TheatreApi, screen: ResolveResponse) => void;
  onJoinCode: (code: string) => void;
  onCreate: (api: TheatreApi, req: CreateScreenRequest) => void;
  message: string | null;
  onDismissMessage: () => void;
  onAbout: () => void;
  /** What is open alone (C-13.22), if anything: its title, and whether it is a file (a screen gets a file, not a link). */
  alone: { title: string; file: boolean } | null;
  onOpenAlone: (files: File[]) => void;
  onPlayLink: (url: string) => void;
  onBackToVideo: () => void;
  onCloseAlone: () => void;
}

export function Lobby(props: Props) {
  const { network, name, onRename, onJoin, onJoinCode, onCreate, message, onDismissMessage, onAbout, alone, onOpenAlone } = props;
  const [lobbies, setLobbies] = useState<TheatreLobby[]>([]);
  const [probes, setProbes] = useState<TheatreProbe[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState<LobbyQuery>({ search: "", visibility: "all", theatreId: null, sort: "viewers" });
  const [code, setCode] = useState("");
  const [theme, setThemeState] = useState<ThemeChoice>(savedTheme);
  const [creating, setCreating] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Mount and Refresh: ping and lobby; every 15 s while visible: lobby only; before creating: ping again if the last
  // one is over a minute old (C-4.10, core/lobbyRefresh.ts).
  const refresher = useRef<LobbyRefresher | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!network) return;
    const r = new LobbyRefresher(network, {
      probes: setProbes,
      lobbies: (l) => {
        setLobbies(l);
        setLoading(false);
      },
    });
    refresher.current = r;
    const stop = r.start();
    return () => {
      stop();
      if (refresher.current === r) refresher.current = null;
    };
  }, [network]);
  const refresh = useCallback(() => void refresher.current?.lobby(), []);
  const freshProbes = useCallback(() => refresher.current?.fresh() ?? Promise.resolve([]), []);
  const staleProbes = useCallback(() => refresher.current?.stale ?? false, []);
  const refreshAll = () => {
    const r = refresher.current;
    if (!r || r.busy) return;
    setRefreshing(true);
    void r.refresh().finally(() => setRefreshing(false));
  };

  const pings = useMemo(() => Object.fromEntries(probes.filter((p) => p.rttMs !== null).map((p) => [p.theatre.id, p.rttMs!])), [probes]);
  const entries = useMemo(() => applyLobbyQuery(mergeLobbies(lobbies, pings), query), [lobbies, pings, query]);

  // A video or audio file dropped anywhere on the lobby plays alone (C-13.22).
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => e.relatedTarget === null && setDragging(false);
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      setDragging(false);
      void droppedFiles(e.dataTransfer).then((files) => files.length > 0 && onOpenAlone(files));
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [onOpenAlone]);

  const join = (theatreId: string, s: LobbyScreen) => {
    const api = network?.api(theatreId);
    if (!api) return;
    // The lobby already tells us enough to skip a resolve round trip, except the internal screen id.
    // If that fails (offline, the theatre down), the code box's path tries every theatre and says what went wrong.
    void api.resolve(s.code).then(
      (r) => (r ? onJoin(api, r) : void refresh()),
      () => onJoinCode(s.code),
    );
  };

  return (
    <div className="lobby">
      <header className="lobby-head">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={40} height={40} />
          <span className="wordmark">Kino</span>
        </div>
        <div className="spacer" />
        <button className="chip name-chip" onClick={onRename} title="Change your name">
          <Icon name="person" size={18} />
          {name || "Set your name"}
        </button>
        <button
          className="btn icon"
          onClick={() => {
            const next = nextTheme(theme);
            setTheme(next);
            setThemeState(next);
          }}
          title={`Theme: ${THEME_NAMES[theme]}. Click to change.`}
          aria-label={`Theme: ${THEME_NAMES[theme]}`}
        >
          <Icon name={theme === "light" ? "lightMode" : theme === "dark" ? "darkMode" : "themeAuto"} />
        </button>
      </header>

      <section className="hero">
        <h1>Watch together, in sync.</h1>
        <p className="muted">Everyone plays their own copy; Kino keeps you in step. Nothing is uploaded.</p>
      </section>

      {message && (
        <div className="message-card" role="status">
          <Icon name="info" />
          <span>{message}</span>
          <span className="spacer" />
          <button className="btn small ghost" onClick={onDismissMessage}>
            Dismiss
          </button>
        </div>
      )}

      <section className="lobby-actions">
        <div className="action-card create-card">
          <h2>Start a screen</h2>
          <p className="muted small">Pick a name; invite people with a code or a link.</p>
          <button className="btn brand large" disabled={!network} onClick={() => setCreating(true)}>
            <Icon name="add" />
            Create a screen
          </button>
        </div>
        <form
          className="action-card join-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) onJoinCode(code);
          }}
        >
          <h2>Join one</h2>
          <p className="muted small">Type the 6-letter code, or paste an invite link.</p>
          <div className="row join-row">
            <input
              className="input code-input"
              placeholder="CODE or link"
              maxLength={300}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-label="Screen code or invite link"
            />
            <button className="btn primary large" disabled={!network || !code.trim()}>
              Join
            </button>
          </div>
        </form>
      </section>

      <div className="alone-line" aria-label="Watch alone">
        <Icon name="movie" />
        {alone ? (
          <>
            <span className="muted">Playing alone:</span>
            <strong className="alone-name" title={alone.title}>
              {alone.title}
            </strong>
            <span className="muted">·</span>
            <button className="btn small" onClick={props.onBackToVideo}>
              Back to video
            </button>
            <span className="muted">·</span>
            <button className="btn small ghost" onClick={props.onCloseAlone}>
              Close
            </button>
            {alone.file && <span className="muted small">A screen you create now starts with it.</span>}
          </>
        ) : (
          <>
            <span className="muted">Watch alone:</span>
            <button className="btn small outlined" onClick={() => pickMediaFile(onOpenAlone)}>
              <Icon name="file" size={18} />
              Open a file
            </button>
            <span className="muted">·</span>
            <button className="btn small outlined" onClick={() => setLinkOpen(true)}>
              <Icon name="link" size={18} />
              Play a link
            </button>
            <span className="muted small">(or drop a file here)</span>
          </>
        )}
      </div>

      <div className="screens-head">
        <h2>Screens</h2>
        <span className="spacer" />
        <button className="btn icon" onClick={refreshAll} disabled={refreshing} title="Refresh" aria-label="Refresh">
          <Icon name="refresh" />
        </button>
      </div>
      <div className="filters">
        <label className="search-bar">
          <Icon name="search" />
          <input
            className="search"
            placeholder="Search screens, hosts or codes"
            value={query.search}
            onChange={(e) => setQuery({ ...query, search: e.target.value })}
          />
        </label>
        <select
          className="chip-select"
          value={query.visibility}
          onChange={(e) => setQuery({ ...query, visibility: e.target.value as LobbyQuery["visibility"] })}
          aria-label="Which screens"
        >
          <option value="all">All screens</option>
          <option value="public">Public</option>
          <option value="private">Private</option>
        </select>
        <select
          className="chip-select"
          value={query.theatreId ?? ""}
          onChange={(e) => setQuery({ ...query, theatreId: e.target.value || null })}
          aria-label="Theatre"
        >
          <option value="">All theatres</option>
          {network?.theatres.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          className="chip-select"
          value={query.sort}
          onChange={(e) => setQuery({ ...query, sort: e.target.value as LobbySort })}
          aria-label="Sort by"
        >
          <option value="viewers">Most viewers</option>
          <option value="ping">Lowest ping</option>
          <option value="name">Name</option>
        </select>
      </div>

      <div className="theatres">
        {(network?.theatres ?? []).map((t) => {
          const l = lobbies.find((x) => x.theatre.id === t.id);
          const p = probes.find((x) => x.theatre.id === t.id);
          const problem = p ? probeProblem(p) : l?.failure ? `unavailable (${l.failure})` : null;
          const known = !!(l || p);
          return (
            <span key={t.id} title={problem ?? ""}>
              <span className={`dot ${known ? (problem ? "bad" : "ok") : ""}`} />
              {t.name}
              {problem ? ` · ${problem}` : pings[t.id] !== undefined ? ` · ${Math.round(pings[t.id]!)} ms` : ""}
            </span>
          );
        })}
      </div>

      <div className="screens">
        {loading ? (
          <div className="empty card">Looking for screens…</div>
        ) : entries.length === 0 ? (
          <div className="empty card">
            {query.search || query.visibility !== "all" || query.theatreId
              ? "No screens match."
              : "No public screens right now. Create one!"}
          </div>
        ) : (
          entries.map((e) => {
            const full = e.screen.viewers >= e.screen.maxViewers;
            return (
              <button key={e.key} className="card screen-row" disabled={full} onClick={() => join(e.theatre.id, e.screen)}>
                <div>
                  <div className="name">
                    {e.screen.visibility === "private" && (
                      <span className="lock" title="Private screen">
                        <Icon name="lock" size={16} />
                      </span>
                    )}
                    {e.screen.name}
                  </div>
                  <div className="meta">
                    {e.screen.host ? `Hosted by ${e.screen.host} · ` : ""}
                    {e.theatre.name}
                    {e.pingMs !== null ? ` · ${Math.round(e.pingMs)} ms` : ""}
                  </div>
                  {e.screen.nowPlaying && (
                    <div className="now-playing" title={e.screen.nowPlaying}>
                      Now playing: {e.screen.nowPlaying}
                    </div>
                  )}
                </div>
                <div className="count">
                  <Icon name="viewers" size={18} />
                  {full ? "Full" : `${e.screen.viewers}/${e.screen.maxViewers}`}
                </div>
              </button>
            );
          })
        )}
      </div>

      <footer className="footer">
        Kino syncs playback only; video never leaves your device. Prefer an app?{" "}
        <a href="https://kino.sriharan.me/download" target="_blank" rel="noreferrer">
          Get Kino for Windows or Android
        </a>
        {" · "}
        <a href="https://github.com/Sriharan-S/kino-enhanced" target="_blank" rel="noreferrer">
          Source
        </a>
        {" · "}
        <button className="link" onClick={onAbout}>
          About
        </button>
      </footer>

      {dragging && (
        <div className="overlay drop page-drop">
          <h3>Drop to watch alone</h3>
        </div>
      )}

      {linkOpen && (
        <PlayLinkDialog
          onClose={() => setLinkOpen(false)}
          onPlay={(url) => {
            setLinkOpen(false);
            props.onPlayLink(url);
          }}
        />
      )}

      {creating && network && (
        <CreateDialog
          network={network}
          probes={probes}
          fresh={freshProbes}
          stale={staleProbes}
          onCancel={() => setCreating(false)}
          onCreate={(api, req) => {
            setCreating(false);
            onCreate(api, req);
          }}
        />
      )}
    </div>
  );
}

function CreateDialog({
  network,
  probes,
  fresh,
  stale,
  onCreate,
  onCancel,
}: {
  network: TheatreNetwork;
  probes: TheatreProbe[];
  /** The probes to create with: taken again first if the last ones are over a minute old (C-4.10). */
  fresh: () => Promise<TheatreProbe[]>;
  stale: () => boolean;
  onCreate: (api: TheatreApi, req: CreateScreenRequest) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [priv, setPriv] = useState(false);
  const [password, setPassword] = useState("");
  const [hidden, setHidden] = useState(false);
  const [maxViewers, setMaxViewers] = useState(10);
  const [theatreId, setTheatreId] = useState("");
  const [checking, setChecking] = useState(false);
  // Opening the dialog pings again when the last ping is over a minute old, so "Automatic" picks from fresh numbers.
  useEffect(() => {
    if (stale()) void fresh();
  }, [fresh, stale]);
  const fastest = Net.fastest(probes);
  const probed = probes.length === network.theatres.length;
  const noneUsable = probed && !fastest;
  const chosen = theatreId ? probes.find((x) => x.theatre.id === theatreId) : undefined;
  // "Automatic" waits for the probes: before them it would fall back to the first theatre, which may be down.
  const choosing = !theatreId && !fastest && !probed;
  const ok =
    !checking && name.trim().length > 0 && (!priv || password.length > 0) && !noneUsable && !choosing && !(chosen && probeProblem(chosen));

  return (
    <Dialog title="Create a screen" onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          // Over a minute since the last ping (the dialog was left open): ping again, then create on the fastest.
          setChecking(true);
          void fresh().then((now) => {
            setChecking(false);
            const pick = theatreId ? now.find((x) => x.theatre.id === theatreId) : Net.fastest(now);
            if (!pick || probeProblem(pick)) return; // it went bad meanwhile: the list now says why
            const api = network.api(pick.theatre.id);
            if (!api) return;
            onCreate(api, {
              name: name.trim(),
              visibility: priv ? "private" : "public",
              ...(priv ? { password, hidden } : {}),
              maxViewers,
            });
          });
        }}
      >
        <label className="field">
          Name
          <input className="input" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder="Movie night" />
        </label>
        <label className="check">
          <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Private (needs a password)
        </label>
        {priv && (
          <>
            <label className="field">
              Password
              <input className="input" type="password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label className="check">
              <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Hide from the lobby (join by code or
              link only)
            </label>
          </>
        )}
        <label className="field">
          Max viewers
          <input
            className="input"
            type="number"
            min={2}
            max={25}
            value={maxViewers}
            onChange={(e) => setMaxViewers(Math.min(25, Math.max(2, Number(e.target.value) || 2)))}
          />
        </label>
        <label className="field">
          Theatre
          <select className="input" value={theatreId} onChange={(e) => setTheatreId(e.target.value)}>
            <option value="">
              Automatic
              {fastest ? ` (${fastest.theatre.name}, ${Math.round(fastest.rttMs ?? 0)} ms)` : probed ? "" : " (checking theatres…)"}
            </option>
            {network.theatres.map((t) => {
              const p = probes.find((x) => x.theatre.id === t.id);
              const problem = p ? probeProblem(p) : null;
              return (
                <option key={t.id} value={t.id} disabled={!!problem}>
                  {t.name}
                  {problem ? ` (${problem})` : p?.rttMs != null ? ` (${Math.round(p.rttMs)} ms)` : ""}
                </option>
              );
            })}
          </select>
        </label>
        {noneUsable && <p className="error-text small">No theatre is available right now; try again in a moment.</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok}>
            {choosing || checking ? "Checking theatres…" : "Create"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
