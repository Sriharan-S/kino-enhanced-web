// The emoji picker behind the reaction bar's "More reactions" button (C-18.3, feature react.emoji). Loaded only when
// first opened: the list (emoji.generated.ts, about 16 KB gzipped) is self-hosted, never fetched from elsewhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { type EmojiEntry, parseEmojiGroups, searchEmoji, TONES, withTone } from "../core/reactions";
import { EMOJI_GROUPS } from "./emoji.generated";

const TONE_NAMES = [
  "Default skin tone",
  "Light skin tone",
  "Medium-light skin tone",
  "Medium skin tone",
  "Medium-dark skin tone",
  "Dark skin tone",
];
const GROUPS = parseEmojiGroups(EMOJI_GROUPS);
const ALL = GROUPS.flatMap((g) => g.emoji);

export default function EmojiPicker({
  tone,
  onTone,
  onPick,
  onClose,
}: {
  tone: number;
  onTone: (tone: number) => void;
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => (query.trim() ? searchEmoji(ALL, query) : null), [query]);
  const sections = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cell = (e: EmojiEntry) => {
    const shown = withTone(e, tone);
    return (
      <button key={e.emoji} type="button" className="emoji-cell" title={e.name} aria-label={e.name} onClick={() => onPick(shown)}>
        {shown}
      </button>
    );
  };

  return (
    <div className="emoji-picker card" role="dialog" aria-label="More reactions">
      <div className="row">
        <strong>Reactions</strong>
        <span className="spacer" />
        <div className="emoji-tones" role="group" aria-label="Skin tone">
          {TONES.map((t, i) => (
            <button
              key={i}
              type="button"
              className={`emoji-tone${i === tone ? " on" : ""}`}
              aria-pressed={i === tone}
              title={TONE_NAMES[i]}
              aria-label={TONE_NAMES[i]}
              onClick={() => onTone(i)}
            >
              {"✋" + t}
            </button>
          ))}
        </div>
        <button className="btn small ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <input
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results?.[0]) {
            e.preventDefault();
            onPick(withTone(results[0], tone));
          }
        }}
        placeholder="Search emoji by name"
        aria-label="Search emoji"
        autoFocus
      />
      {!results && (
        <div className="emoji-cats" role="group" aria-label="Categories">
          {GROUPS.map((g, i) => (
            <button
              key={g.name}
              type="button"
              className="btn ghost small"
              title={g.name}
              aria-label={g.name}
              onClick={() => sections.current[i]?.scrollIntoView({ block: "start" })}
            >
              {g.emoji[0]!.emoji}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-scroll">
        {results ? (
          results.length > 0 ? (
            <div className="emoji-grid">{results.map(cell)}</div>
          ) : (
            <p className="muted small">No emoji called “{query.trim()}”.</p>
          )
        ) : (
          GROUPS.map((g, i) => (
            <section
              key={g.name}
              ref={(el) => {
                sections.current[i] = el;
              }}
              aria-label={g.name}
            >
              <h4 className="emoji-group muted small">{g.name}</h4>
              <div className="emoji-grid">{g.emoji.map(cell)}</div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
