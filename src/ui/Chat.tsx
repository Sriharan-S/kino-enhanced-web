// The Chat tab (spec §18): messages, history, system messages, reactions, GIFs and pasted GIF links.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CHAT_MAX_CHARS, cleanChatText, type GifResult, gifFromLink, isGifLink, searchGifs } from "../core/chat";
import { load, store } from "../core/net";
import { type ChatMessage, Features, Permissions } from "../core/protocol";
import { parseUse, quickBar, recordUse, TONES, toneKey, usageKey } from "../core/reactions";
import type { ScreenSession } from "../core/session";
import { describeError, useSubscribe } from "./common";
import { Icon } from "./Icon";

/** The emoji picker and its list load only when first opened (C-18.3). */
const EmojiPicker = lazy(() => import("./EmojiPicker"));
/** Reaction counts and the skin tone are kept per profile (`?profile=` in the address), like the device identity. */
const profile = (typeof location === "object" ? new URLSearchParams(location.search).get("profile") : null) ?? "default";

// Before 2026-12-08 each person pasted their own GIPHY key; Kino has its own now (the Worker's secret). Forget theirs.
store("kino.giphyKey", null);

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function ChatPanel({ session: s, active }: { session: ScreenSession; active: boolean }) {
  useSubscribe(s.changed);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  // What this profile reacted with (C-18.3). Every reaction counts at once (uses), but the quick bar is worked out from
  // `usage`, which changes only on entering the screen and after a pick from the picker, so a button never moves under
  // the pointer.
  const [usage, setUsage] = useState(() => parseUse(load(usageKey(profile))));
  const uses = useRef(usage);
  const [tone, setTone] = useState(() => {
    const t = Number(load(toneKey(profile)) ?? 0);
    return Number.isInteger(t) && t >= 0 && t < TONES.length ? t : 0;
  });
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastAction = useRef(0);

  const muted = !!s.self?.muted;
  const hiddenCount = s.chat.filter((m) => s.quiet.hidden(m.from)).length;
  const canSend = s.can(Permissions.ChatSend) && !muted;
  const canGif = s.can(Permissions.ChatGif) && !muted;
  const canReact = s.can(Permissions.ChatReact) && !muted;
  const anyEmoji = s.supports(Features.ReactEmoji);
  const bar = useMemo(() => quickBar(usage, anyEmoji), [usage, anyEmoji]);
  const blocked = muted ? "You are muted in this screen." : !s.can(Permissions.ChatSend) ? "You can't chat in this screen." : null;

  // Keep the newest message in view unless the viewer has scrolled up to read.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });
  useEffect(() => {
    if (active && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [active]);

  // Rate limits and permission errors right after a chat action are shown here, where they can be read (C-18.7).
  useEffect(
    () =>
      s.error.on((e) => {
        if (performance.now() - lastAction.current > 3000) return;
        setNotice(e.code === "rate_limited" ? "Slow down a little." : describeError(e.code, e.message));
        setTimeout(() => setNotice(null), 4000);
      }),
    [s],
  );

  const send = () => {
    const text = cleanChatText(input);
    if (!text || !canSend) return;
    lastAction.current = performance.now();
    if (isGifLink(text) && canGif) s.sendGif(gifFromLink(text));
    else s.sendChat(text);
    setInput("");
    stick.current = true;
  };

  const react = (emoji: string) => {
    lastAction.current = performance.now();
    s.react(emoji);
    uses.current = recordUse(uses.current, emoji, Date.now());
    store(usageKey(profile), JSON.stringify(uses.current));
  };

  return (
    <div className="chat">
      <div
        className="chat-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        aria-live="polite"
      >
        {s.chat.length === 0 && <p className="muted small">No messages yet. Say hello!</p>}
        {s.chat
          .filter((m) => !s.quiet.hidden(m.from))
          .map((m) => (
            <Message key={m.id} m={m} mine={m.from === s.self?.id} session={s} />
          ))}
        {hiddenCount > 0 && (
          <p className="muted small">
            {hiddenCount} message{hiddenCount > 1 ? "s" : ""} from people you hid.{" "}
            <button className="link small" onClick={() => s.quiet.showAllHidden()}>
              Show them
            </button>
          </p>
        )}
      </div>

      <div className="reaction-bar" aria-label="Reactions">
        {bar.map((e) => (
          <button
            key={e}
            className="btn ghost small"
            disabled={!canReact}
            onClick={() => react(e)}
            title={canReact ? `React ${e}` : "You can't react here"}
          >
            {e}
          </button>
        ))}
        {anyEmoji && (
          <button
            className="btn ghost small"
            disabled={!canReact}
            onClick={() => setEmojiOpen(true)}
            title={canReact ? "More reactions" : "You can't react here"}
            aria-label="More reactions"
          >
            <Icon name="emoji" size={20} />
          </button>
        )}
      </div>

      {notice && <p className="error-text small chat-notice">{notice}</p>}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          className="input"
          rows={2}
          maxLength={CHAT_MAX_CHARS}
          value={input}
          disabled={!canSend}
          placeholder={blocked ?? "Message"}
          title={blocked ?? "Enter sends; Shift+Enter starts a new line"}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          aria-label="Chat message"
        />
        <div className="row">
          <button
            type="button"
            className="btn small"
            disabled={!canGif}
            onClick={() => setPicker(true)}
            title={canGif ? "Send a GIF" : "You can't send GIFs here"}
          >
            GIF
          </button>
          <span className="muted small">{input.length > CHAT_MAX_CHARS - 100 ? `${CHAT_MAX_CHARS - input.length} left` : ""}</span>
          <span className="spacer" />
          <button className="btn small primary" disabled={!canSend || !cleanChatText(input)}>
            Send
          </button>
        </div>
      </form>

      {emojiOpen && anyEmoji && canReact && (
        <Suspense fallback={<div className="emoji-picker card muted small">Loading emoji…</div>}>
          <EmojiPicker
            tone={tone}
            onTone={(t) => {
              setTone(t);
              store(toneKey(profile), String(t));
            }}
            onClose={() => setEmojiOpen(false)}
            onPick={(e) => {
              setEmojiOpen(false);
              react(e);
              setUsage(uses.current);
            }}
          />
        </Suspense>
      )}

      {picker && (
        <GifPicker
          onClose={() => setPicker(false)}
          onPick={(r) => {
            setPicker(false);
            lastAction.current = performance.now();
            s.sendGif(r.gif);
            stick.current = true;
          }}
        />
      )}
    </div>
  );
}

function Message({ m, mine, session: s }: { m: ChatMessage; mine: boolean; session: ScreenSession }) {
  if (m.kind === "system") {
    return (
      <div className="msg system">
        <span>{m.text}</span> <span className="time">{clock(m.at)}</span>
      </div>
    );
  }
  const gif = m.kind === "gif" && m.gif && isGifLink(m.gif.url) ? m.gif : null;
  const scale = gif?.width && gif.height ? Math.min(1, 220 / gif.width, 180 / gif.height) : 1;
  return (
    <div className={`msg ${mine ? "mine" : ""}`}>
      <div className="meta">
        <strong>{m.name}</strong> <span className="time">{clock(m.at)}</span>
        {!mine && m.from && (
          <span className="msg-actions">
            {s.quiet.of(m.from) === null && (
              <button
                className="link small"
                onClick={() => s.quiet.set(m.from!, "mute")}
                title="No pop-ups from them; their messages stay here"
              >
                Mute pop-ups
              </button>
            )}
            <button
              className="link small"
              onClick={() => s.quiet.set(m.from!, "hide")}
              title="Hide their messages, GIFs and reactions on this device"
            >
              Hide
            </button>
          </span>
        )}
      </div>
      {gif ? (
        <img
          className="gif"
          src={gif.url}
          alt={gif.title ?? "GIF"}
          title={gif.title ?? undefined}
          loading="lazy"
          referrerPolicy="no-referrer"
          width={gif.width ? Math.round(gif.width * scale) : undefined}
          height={gif.height ? Math.round(gif.height * scale) : undefined}
        />
      ) : (
        <div className="text">{m.kind === "gif" ? "(a GIF from a host Kino doesn't show)" : m.text}</div>
      )}
    </div>
  );
}

function GifPicker({ onPick, onClose }: { onPick: (r: GifResult) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GifResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback((q: string, signal: AbortSignal) => {
    setError(null);
    searchGifs(q, signal).then(setResults, (e: unknown) => {
      if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
    });
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => run(query, ctl.signal), query ? 350 : 0);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [query, run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="gif-picker card" role="dialog" aria-label="Send a GIF">
      <div className="row">
        <strong>GIFs</strong>
        <span className="spacer" />
        <button className="btn small ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <input
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search GIPHY (trending when empty)"
        autoFocus
      />
      {error && <p className="error-text small">{error}</p>}
      <div className="gif-grid">
        {results === null && !error && <p className="muted small">Loading…</p>}
        {results?.length === 0 && <p className="muted small">No GIFs found.</p>}
        {results?.map((r) => (
          <button key={r.gif.url} className="gif-cell" onClick={() => onPick(r)} title={r.gif.title ?? "GIF"}>
            <img src={r.previewUrl} alt={r.gif.title ?? "GIF"} loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        Powered by GIPHY
      </p>
    </div>
  );
}
