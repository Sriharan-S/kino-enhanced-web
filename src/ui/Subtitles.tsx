// Subtitles (spec §17, roadmap C-17): what to show per item (off, a shared file, your own file), sharing, a timing
// offset per file and the look, all kept on this device; Kino draws the lines over the picture itself.
import { useEffect, useRef, useState } from "react";
import { load, store } from "../core/net";
import { Permissions, type SubMeta } from "../core/protocol";
import type { ScreenSession } from "../core/session";
import { type Cue, cuesAt, parseSubtitles, type SubFormat, subFormatOf } from "../core/subs";
import type { Playback } from "../core/sync";
import { useLightDismiss } from "./common";
import { Icon } from "./Icon";

/** What a viewer shows for one item (C-17.9). */
export type SubChoice = { kind: "off" } | { kind: "shared"; id: string } | { kind: "own"; name: string; cues: Cue[] };

export interface SubStyle {
  size: number; // % of the default
  colour: "white" | "yellow";
  background: boolean;
}

const STYLE_KEY = "kino.subStyle";
const OFFSET_KEY = (name: string) => `kino.subOffset.${name}`;

export function loadSubStyle(): SubStyle {
  try {
    const v = JSON.parse(load(STYLE_KEY) ?? "null") as Partial<SubStyle> | null;
    return {
      size: Math.max(50, Math.min(250, Number(v?.size) || 100)),
      colour: v?.colour === "yellow" ? "yellow" : "white",
      background: !!v?.background,
    };
  } catch {
    return { size: 100, colour: "white", background: false };
  }
}

/** The timing offset for a subtitle file, in seconds (C-17.10: per file, ±10 s, remembered on this device). */
export const loadSubOffset = (name: string) => Math.max(-10, Math.min(10, Number(load(OFFSET_KEY(name))) || 0));

/** Reads a subtitle file the viewer picked. */
export async function readSubtitleFile(file: File): Promise<{ name: string; format: SubFormat; cues: Cue[]; bytes: Uint8Array }> {
  const format = subFormatOf(file.name);
  if (!format) throw new Error("Kino reads .srt, .vtt, .ass and .ssa subtitle files.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const cues = parseSubtitles(new TextDecoder().decode(bytes), format);
  if (cues.length === 0) throw new Error(`No subtitle lines found in ${file.name}.`);
  return { name: file.name, format, cues, bytes };
}

/** The lines showing now, drawn over the picture (bottom centre). */
export function SubtitleLayer({
  cues,
  playback,
  offset,
  look,
}: {
  cues: Cue[] | null;
  playback: Playback;
  offset: number;
  look: SubStyle;
}) {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    if (!cues) {
      setLines([]);
      return;
    }
    const t = setInterval(() => {
      const pos = playback.position;
      const now = pos === null ? [] : cuesAt(cues, pos, offset).map((c) => c.text);
      setLines((prev) => (prev.join("\n\u0000") === now.join("\n\u0000") ? prev : now));
    }, 100);
    return () => clearInterval(t);
  }, [cues, playback, offset]);
  if (lines.length === 0) return null;
  return (
    <div className="subs-layer" aria-live="off">
      <div
        className={`subs-text${look.background ? " boxed" : ""}`}
        style={{ fontSize: `calc(clamp(14px, 3.2vmin, 34px) * ${look.size / 100})`, color: look.colour === "yellow" ? "#ffe14d" : "#fff" }}
      >
        {lines.join("\n")}
      </div>
    </div>
  );
}

/** The Subtitles pop-up from the bottom bar. */
export function SubtitlesPanel({
  session: s,
  itemId,
  choice,
  onChoose,
  nearby,
  look,
  onLook,
  offset,
  onOffset,
  onClose,
}: {
  session: ScreenSession | null; // null when watching alone: nothing to share
  itemId: string;
  choice: SubChoice;
  onChoose: (c: SubChoice) => void;
  /** A subtitle file named after the video, offered with it (C-17.2). */
  nearby: File | null;
  look: SubStyle;
  onLook: (l: SubStyle) => void;
  offset: number;
  onOffset: (seconds: number) => void;
  onClose: () => void;
}) {
  useLightDismiss(true, "subs", onClose);
  const [share, setShare] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const shared = s?.subs.filter((x) => x.itemId === itemId) ?? [];
  const canShare = !!s?.can(Permissions.SubtitlesShare);
  const sel = choice.kind === "shared" ? s?.subs.find((x) => x.id === choice.id) : undefined;
  const mayUnshare = (m: SubMeta | undefined) => !!m && (m.from === s?.self?.id || canShare);

  const pick = async (file: File) => {
    setStatus(null);
    try {
      const sub = await readSubtitleFile(file);
      onChoose({ kind: "own", name: sub.name, cues: sub.cues });
      if (share && canShare && s) {
        setBusy(true);
        await s.shareSubtitle(itemId, sub.name, sub.format, sub.bytes);
        setStatus(`Shared ${sub.name} with everyone.`);
      }
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="subs-pop card" role="dialog" aria-label="Subtitles" data-pop="subs">
      <div className="row">
        <h3 className="pop-title">Subtitles</h3>
        <span className="spacer" />
        <button className="btn icon small ghost" onClick={onClose} aria-label="Close" title="Close">
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className="subs-choices" role="radiogroup" aria-label="Show">
        <label className="check small">
          <input type="radio" name="sub" checked={choice.kind === "off"} onChange={() => onChoose({ kind: "off" })} />
          Off
        </label>
        {shared.map((m) => (
          <label key={m.id} className="check small">
            <input
              type="radio"
              name="sub"
              checked={choice.kind === "shared" && choice.id === m.id}
              onChange={() => onChoose({ kind: "shared", id: m.id })}
            />
            Shared by {m.fromName}: {m.name}
          </label>
        ))}
        {nearby && !(choice.kind === "own" && choice.name === nearby.name) && (
          <label className="check small">
            <input
              type="radio"
              name="sub"
              checked={false}
              onChange={() =>
                void readSubtitleFile(nearby)
                  .then((sub) => onChoose({ kind: "own", name: sub.name, cues: sub.cues }))
                  .catch((e: Error) => setStatus(e.message))
              }
            />
            Next to the video: {nearby.name}
          </label>
        )}
        {choice.kind === "own" && (
          <label className="check small">
            <input type="radio" name="sub" checked readOnly />
            Your file: {choice.name}
          </label>
        )}
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <button className="btn small" disabled={busy} onClick={() => fileInput.current?.click()}>
          Load a file…
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".srt,.vtt,.ass,.ssa"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void pick(f);
          }}
        />
        {canShare && (
          <label className="check small" style={{ margin: 0 }}>
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            Also share with viewers
          </label>
        )}
        {mayUnshare(sel) && (
          <button
            className="btn small"
            onClick={() => {
              s?.unshareSubtitle(sel!.id);
              onChoose({ kind: "off" });
              setStatus(`Stopped sharing ${sel!.name}.`);
            }}
            title="Removes it for everyone; anyone showing it goes back to Off"
          >
            Stop sharing
          </button>
        )}
      </div>
      {status && <p className="small muted">{status}</p>}
      <p className="small muted" style={{ marginBottom: 4 }}>
        Only on this device
      </p>
      <label className="field small">
        Timing: {offset > 0 ? "+" : ""}
        {offset.toFixed(1)} s (+ = later)
        <input type="range" min={-10} max={10} step={0.1} value={offset} onChange={(e) => onOffset(Number(e.target.value))} />
      </label>
      <label className="field small">
        Size: {look.size}%
        <input
          type="range"
          min={50}
          max={250}
          step={10}
          value={look.size}
          onChange={(e) => onLook({ ...look, size: Number(e.target.value) })}
        />
      </label>
      <div className="row" style={{ gap: 10 }}>
        <label className="check small">
          <input
            type="checkbox"
            checked={look.colour === "yellow"}
            onChange={(e) => onLook({ ...look, colour: e.target.checked ? "yellow" : "white" })}
          />
          Yellow
        </label>
        <label className="check small">
          <input type="checkbox" checked={look.background} onChange={(e) => onLook({ ...look, background: e.target.checked })} />
          Background box
        </label>
      </div>
    </div>
  );
}

export function saveSubStyle(look: SubStyle) {
  store(STYLE_KEY, JSON.stringify(look));
}

export function saveSubOffset(name: string, seconds: number) {
  store(OFFSET_KEY(name), seconds === 0 ? null : String(seconds));
}
