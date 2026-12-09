// Subtitles (spec §17, roadmap C-17): what to show per item (off, a shared file, your own file), sharing, a timing
// offset per file and the look, all kept on this device; Kino draws the lines over the picture itself.
import { useEffect, useRef, useState } from "react";
import { load, store } from "../core/net";
import { Permissions, type SubMeta } from "../core/protocol";
import type { ScreenSession } from "../core/session";
import { type Cue, cuesAt, decodeSubtitles, parseSubtitles, type SubFormat, subFormatOf } from "../core/subs";
import {
  clampSubOffset,
  formatSubOffset,
  MAX_SUB_OFFSET,
  OUTLINE_COLOURS,
  parseSubStyle,
  SUB_COLOURS,
  SUB_FONTS,
  type SubFont,
  type SubStyle,
  subTextCss,
} from "../core/subStyle";
import type { Playback } from "../core/sync";
import { useLightDismiss } from "./common";
import { Icon } from "./Icon";

/** What a viewer shows for one item (C-17.9). */
export type SubChoice = { kind: "off" } | { kind: "shared"; id: string } | { kind: "own"; name: string; cues: Cue[] };

export type { SubStyle };

const STYLE_KEY = "kino.subStyle";
const OFFSET_KEY = (name: string) => `kino.subOffset.${name}`;

/** The look (C-17.11), checked on read: anything unknown falls back to the default. */
export function loadSubStyle(): SubStyle {
  try {
    return parseSubStyle(JSON.parse(load(STYLE_KEY) ?? "null"));
  } catch {
    return parseSubStyle(null);
  }
}

/** The timing offset for a subtitle file, in seconds (C-17.10: per file, ±10 s in 0.1 s steps, on this device). */
export const loadSubOffset = (name: string) => clampSubOffset(load(OFFSET_KEY(name)));

/** Reads a subtitle file the viewer picked. */
export async function readSubtitleFile(file: File): Promise<{ name: string; format: SubFormat; cues: Cue[]; bytes: Uint8Array }> {
  const format = subFormatOf(file.name);
  if (!format) throw new Error("Kino reads .srt, .vtt, .ass and .ssa subtitle files.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const cues = parseSubtitles(decodeSubtitles(bytes), format);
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
  const css = subTextCss(look);
  // Position: 100 puts the lines' bottom at the layer's bottom, 0 their top at its top (Windows' sub-pos).
  return (
    <div className="subs-layer" aria-live="off">
      <div className="subs-place" style={{ top: `${look.position}%`, transform: `translateY(-${look.position}%)` }}>
        <div
          className={`subs-text${look.background ? " boxed" : ""}`}
          style={{
            fontSize: `calc(clamp(14px, 3.2vmin, 34px) * ${css.fontScale})`,
            fontFamily: css.fontFamily,
            color: css.color,
            textShadow: css.textShadow,
            background: css.background,
          }}
        >
          {lines.join("\n")}
        </div>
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
  /** The offset belongs to a subtitle file: without one chosen there is nothing to shift (C-17.10). */
  const offsetOn = choice.kind !== "off";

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
      <div className="field small">
        <span>Timing: {formatSubOffset(offset)} (+ = later)</span>
        <div className="row" style={{ gap: 4 }}>
          <button
            type="button"
            className="btn icon small ghost"
            disabled={!offsetOn || offset <= -MAX_SUB_OFFSET}
            onClick={() => onOffset(clampSubOffset(offset - 0.1))}
            title="0.1 s earlier"
            aria-label="0.1 s earlier"
          >
            −
          </button>
          <input
            type="range"
            aria-label="Timing"
            min={-MAX_SUB_OFFSET}
            max={MAX_SUB_OFFSET}
            step={0.1}
            value={offset}
            disabled={!offsetOn}
            onChange={(e) => onOffset(clampSubOffset(Number(e.target.value)))}
            style={{ flex: 1 }}
          />
          <button
            type="button"
            className="btn icon small ghost"
            disabled={!offsetOn || offset >= MAX_SUB_OFFSET}
            onClick={() => onOffset(clampSubOffset(offset + 0.1))}
            title="0.1 s later"
            aria-label="0.1 s later"
          >
            +
          </button>
        </div>
      </div>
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
        <label className="field small" style={{ flex: 1 }}>
          Font
          <select className="input compact" value={look.font} onChange={(e) => onLook({ ...look, font: e.target.value as SubFont })}>
            {SUB_FONTS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label className="field small" style={{ flex: 1 }}>
          Colour
          <select className="input compact" value={look.colour} onChange={(e) => onLook({ ...look, colour: e.target.value })}>
            {SUB_COLOURS.map(([label, hex]) => (
              <option key={hex} value={hex}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <label className="field small" style={{ flex: 1 }}>
          Outline: {look.outline}
          <input
            type="range"
            min={0}
            max={8}
            step={0.5}
            value={look.outline}
            disabled={look.background}
            onChange={(e) => onLook({ ...look, outline: Number(e.target.value) })}
          />
        </label>
        <label className="field small" style={{ flex: 1 }}>
          Outline colour
          <select
            className="input compact"
            value={look.outlineColour}
            disabled={look.background}
            onChange={(e) => onLook({ ...look, outlineColour: e.target.value })}
          >
            {OUTLINE_COLOURS.map(([label, hex]) => (
              <option key={hex} value={hex}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <label className="check small">
          <input type="checkbox" checked={look.background} onChange={(e) => onLook({ ...look, background: e.target.checked })} />
          Background box
        </label>
        <label className="field small" style={{ flex: 1 }}>
          Box opacity: {Math.round(look.boxOpacity * 100)}%
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(look.boxOpacity * 100)}
            disabled={!look.background}
            onChange={(e) => onLook({ ...look, boxOpacity: Number(e.target.value) / 100 })}
          />
        </label>
      </div>
      <label className="field small">
        Position: {look.position} (100 = bottom)
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={look.position}
          onChange={(e) => onLook({ ...look, position: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}

export function saveSubStyle(look: SubStyle) {
  store(STYLE_KEY, JSON.stringify(look));
}

export function saveSubOffset(name: string, seconds: number) {
  const v = clampSubOffset(seconds);
  store(OFFSET_KEY(name), v === 0 ? null : String(v));
}
