// Watching alone (roadmap C-13.22): the player without a screen. The same stage, bars and pop-ups as in a screen
// (ScreenView.tsx), with the local controls only: no chat, viewers, playlist, ready check, sync offset or sync details.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { diag } from "../core/diag";
import { seekTimeAt, seekXAt } from "../core/media";
import { focusKind, resolveShortcut, VOLUME_STEP } from "../core/shortcuts";
import { resumedNotice, soloLink, soloShortcut } from "../core/solo";
import { subFormatOf } from "../core/subs";
import { clampView, resetView, saveView, saveVolume, savedVolume, viewFor, type ViewSettings } from "../core/view";
import { fileKey } from "../player/controller";
import type { SoloPlayer } from "../player/solo";
import type { PlaybackSwitch } from "../player/switch";
import { clockTime, Dialog, formatTime, useLightDismiss } from "./common";
import { Icon } from "./Icon";
import { useVideoTaps } from "./videoTaps";
import { bindSoloMediaSession } from "./mediaSession";
import {
  ChapterMarks,
  droppedFiles,
  isDefaultView,
  PicturePanel,
  type PictureProps,
  previewText,
  usePictureBox,
  useWakeLock,
} from "./ScreenView";
import { effectiveSubChoice, subOffsetName } from "../core/subChoice";
import {
  embeddedList,
  useEmbeddedSubs,
  loadSubOffset,
  loadSubStyle,
  readSubtitleFile,
  saveSubOffset,
  saveSubStyle,
  type SubChoice,
  SubtitleLayer,
  SubtitlesPanel,
} from "./Subtitles";

/** The same timings as in a screen (ScreenView.tsx). */
const DOUBLE_CLICK_MS = 250;
const HIDE_CONTROLS_MS = 3000;
const SEEK_REPEAT_MS = 250;

/** What the pickers accept: the same list as the screen's "Open files…". */
const MEDIA_ACCEPT = "video/*,audio/*,.mkv,.mov,.avi,.ts,.m2ts,.flac,.opus";

/** The file picker for watching alone: one video or audio file. */
export function pickMediaFile(then: (files: File[]) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = MEDIA_ACCEPT;
  input.onchange = () => then([...(input.files ?? [])]);
  input.click();
}

/** "Not video or audio" for a pick or drop that has neither (the same words as in a screen). */
export const NOT_MEDIA = "Those aren't video or audio files.";

interface Props {
  solo: SoloPlayer;
  playback: PlaybackSwitch;
  /** Back to the lobby; the file stays open. */
  onLobby: () => void;
  /** Play other files alone (picked or dropped); false when none of them is video or audio. */
  onOpenFiles: (files: File[]) => boolean;
}

export function SoloView({ solo, playback, onLobby, onOpenFiles }: Props) {
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((n) => n + 1), []);
  const v = playback.video;
  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [idle, setIdle] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [subLook, setSubLook] = useState(loadSubStyle);
  const [subOffsetTick, setSubOffsetTick] = useState(0);
  const idleRef = useRef(false);
  idleRef.current = idle;
  const wokeByTap = useRef(false);
  const playing = !v.paused;

  const toast = useCallback((text: string) => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]); // at most 3, as in a screen
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  // Mount the shared <video> element, and follow it and the player. Leaving (the lobby) parks the player: it pauses,
  // and plays on when it comes back if it was playing.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.prepend(v);
    v.volume = savedVolume();
    const follow = () => saveVolume(v.volume);
    const events = ["play", "pause", "playing", "timeupdate", "durationchange", "loadedmetadata", "seeked", "ended", "emptied"];
    for (const e of events) v.addEventListener(e, bump);
    v.addEventListener("volumechange", follow);
    v.addEventListener("volumechange", bump);
    const onPlaying = () => setBlocked(false);
    v.addEventListener("playing", onPlaying);
    playback.onPlayBlocked = () => setBlocked(true);
    const changed = () => {
      const at = solo.takeResumed();
      if (at !== null) toast(resumedNotice(formatTime(at)));
      bump();
    };
    solo.onChange = changed;
    changed();
    solo.show();
    return () => {
      for (const e of events) v.removeEventListener(e, bump);
      v.removeEventListener("volumechange", follow);
      v.removeEventListener("volumechange", bump);
      v.removeEventListener("playing", onPlaying);
      playback.onPlayBlocked = null;
      solo.onChange = () => {};
      solo.park();
      v.remove();
    };
  }, [solo, playback, v, bump, toast]);

  useEffect(() => bindSoloMediaSession(v, solo.title, (play) => playback.html5.setPaused(!play)), [v, solo, solo.title, playback]);
  useWakeLock(playing);

  // Picture settings (C-16.1 to C-16.3, C-16.6), under the file's key once it is known, as in a screen.
  const viewKey = solo.key;
  const [picture, setPicture] = useState(() => viewFor(viewKey));
  const shownKey = useRef(viewKey);
  if (shownKey.current !== viewKey) {
    shownKey.current = viewKey;
    setPicture(viewFor(viewKey));
  }
  const changePicture = useCallback(
    (p: Partial<ViewSettings>, perFile?: boolean) =>
      setPicture((old) => {
        const next = { view: clampView({ ...old.view, ...p }), perFile: perFile ?? old.perFile };
        saveView(viewKey, next.view, next.perFile);
        return next;
      }),
    [viewKey],
  );
  const resetPicture = useCallback(() => setPicture((p) => ({ view: resetView(viewKey, p.perFile), perFile: false })), [viewKey]);
  usePictureBox(boxRef, v, picture.view);

  // Subtitles (C-17): your own files and the file's own text tracks (C-17.4); the choice stays with the open file.
  const inspection = solo.inspection; // set once the file has been read
  const embeddedSource = useMemo(() => {
    const insp = inspection;
    return solo.source.kind === "file" && insp?.header
      ? { key: fileKey(solo.source.file), file: solo.source.file, header: insp.header }
      : null;
  }, [solo, inspection]);
  const subChoice = effectiveSubChoice(solo.subChoice, [], embeddedList(embeddedSource));
  const embeddedSubs = useEmbeddedSubs(embeddedSource, subChoice.kind === "embedded" ? subChoice.track : null);
  const subName = subOffsetName(subChoice, () => null, solo.title);
  const subCues = subChoice.kind === "own" ? subChoice.cues : subChoice.kind === "embedded" ? embeddedSubs.cues : null;
  void subOffsetTick; // re-read the offset after a change
  const subOffset = subName ? loadSubOffset(subName) : 0;
  const chooseSub = (c: SubChoice) => {
    solo.subChoice = c;
    bump();
  };

  const togglePlay = useCallback(
    (via: string) => {
      diag.add("ui", `alone: play/pause (${via})`);
      solo.toggle();
    },
    [solo],
  );
  const seekBy = useCallback((delta: number) => solo.seek(v.currentTime + delta), [solo, v]);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen();
  }, []);

  // A click on the picture plays or pauses once it's clear it isn't half of a double-click (fullscreen).
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Touch and pen (C-12.8): a tap plays or pauses once no second tap follows, a double tap is fullscreen, and in
  // fullscreen a tap while the bars are hidden only brings them back. The mouse keeps the click handling below.
  const taps = useVideoTaps({
    onPicture: (t: EventTarget) => t === v,
    barsHidden: () => idleRef.current,
    tap: () => togglePlay("tap on the video"),
    doubleTap: () => fullscreen(),
  });
  const onVideoClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target !== v) return;
      if (wokeByTap.current || taps.fromTouch(e)) {
        wokeByTap.current = false; // a touch's click: the taps handled it (C-12.8)
        return;
      }
      if (clickTimer.current) clearTimeout(clickTimer.current);
      if (e.detail > 1) {
        clickTimer.current = null;
        return;
      }
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null;
        togglePlay("click on the video");
      }, DOUBLE_CLICK_MS);
    },
    [v, togglePlay, taps],
  );
  useEffect(() => () => void (clickTimer.current && clearTimeout(clickTimer.current)), []);

  // Fullscreen bars (C-12.13): they fade after 3 s without input while playing, as in a screen.
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerOnBars = useRef(false);
  const wake = useCallback(() => {
    setIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    const check = () => {
      const stage = stageRef.current;
      idleTimer.current = null;
      if (!stage || document.fullscreenElement !== stage) return;
      const busy = pointerOnBars.current || !!stage.querySelector(".offset-pop, .subs-pop");
      if (!v.paused && !busy) setIdle(true);
      else idleTimer.current = setTimeout(check, 1000);
    };
    idleTimer.current = setTimeout(check, HIDE_CONTROLS_MS);
  }, [v]);
  useEffect(() => {
    const onFullscreen = () => wake();
    const onPause = () => idleRef.current && wake(); // paused or ended: the bars come back and stay
    document.addEventListener("fullscreenchange", onFullscreen);
    v.addEventListener("pause", onPause);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      v.removeEventListener("pause", onPause);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [wake, v]);
  const onStagePointer = (e: React.PointerEvent) => {
    pointerOnBars.current = e.target instanceof Element && !!e.target.closest(".topbar, .controls");
    if (e.type === "pointerdown") wokeByTap.current = idleRef.current;
    wake();
  };

  // Keyboard shortcuts (C-12.7), as in a screen, without next and previous.
  const lastSeekKey = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector(".dialog")) return;
      const target = e.target instanceof Element ? e.target : null;
      const focus = focusKind(target, stageRef.current?.querySelector(".controls .seek") ?? null);
      if (focus !== "text") wake();
      const shortcut = resolveShortcut(e.key, focus, e.repeat);
      if (!shortcut || !soloShortcut(shortcut)) return;
      e.preventDefault();
      switch (shortcut.action) {
        case "togglePlay":
          togglePlay(`key ${e.key === " " ? "space" : e.key.toLowerCase()}`);
          break;
        case "seek": {
          const now = performance.now();
          if (e.repeat && now - lastSeekKey.current < SEEK_REPEAT_MS) return;
          lastSeekKey.current = now;
          seekBy(shortcut.seconds);
          break;
        }
        case "volumeUp":
          v.volume = Math.min(1, Math.round((v.volume + VOLUME_STEP) * 100) / 100);
          v.muted = false;
          break;
        case "volumeDown":
          v.volume = Math.max(0, Math.round((v.volume - VOLUME_STEP) * 100) / 100);
          v.muted = v.volume === 0;
          break;
        case "toggleMute":
          v.muted = !v.muted;
          break;
        case "toggleFullscreen":
          fullscreen();
          break;
        case "restart":
          diag.add("ui", "alone: restart (key home)");
          solo.seek(0);
          break;
        default:
          break;
      }
      bump();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [solo, v, togglePlay, seekBy, fullscreen, wake, bump]);

  const openFiles = (files: File[]) => {
    if (!onOpenFiles(files)) toast(NOT_MEDIA);
  };

  // A drop plays the file instead; a lone subtitle file is shown with this one (C-17.4).
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = await droppedFiles(e.dataTransfer);
    if (files.length === 0) return;
    if (files.length === 1 && subFormatOf(files[0]!.name)) {
      void readSubtitleFile(files[0]!)
        .then((sub) => chooseSub({ kind: "own", name: sub.name, cues: sub.cues }))
        .catch((err: Error) => toast(err.message));
      return;
    }
    openFiles(files);
  };

  const startClick = () => {
    setBlocked(false);
    void v.play().catch(() => setBlocked(true));
  };

  const pictureProps: PictureProps | null = viewKey ? { ...picture, change: changePicture, reset: resetPicture } : null;

  return (
    <div
      className="screen no-side alone"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={onDrop}
    >
      <div className={`stage${idle ? " idle" : ""}`} ref={stageRef} onPointerMove={onStagePointer} onPointerDown={onStagePointer}>
        <div className="topbar">
          <div className="top-left">
            <div className="title" title={solo.title}>
              {solo.title}
            </div>
            <div className="screen-line small">
              <span>Not in a screen</span>
            </div>
          </div>
          <span className="spacer" />
          <button className="btn ghost" onClick={() => pickMediaFile(openFiles)} title="Play another file alone">
            Open a file
          </button>
          <button className="btn ghost" onClick={onLobby} title="Back to the lobby; the file stays open">
            <Icon name="leave" />
            Lobby
          </button>
        </div>

        <div
          className="video-box"
          ref={boxRef}
          onDoubleClick={(e) => !taps.fromTouch(e) && e.target === v && fullscreen()}
          onClick={onVideoClick}
          {...taps.handlers}
        >
          {solo.error ? (
            <div className="overlay">
              <div className="box">
                <h3>Can't play here</h3>
                <p>{solo.error}</p>
                {solo.source.kind === "file" && (
                  <button className="btn" onClick={() => pickMediaFile(openFiles)}>
                    Open another file…
                  </button>
                )}
              </div>
            </div>
          ) : blocked ? (
            <div className="overlay" style={{ cursor: "pointer" }} onClick={startClick}>
              <div className="box">
                <h3>▶ Click to start</h3>
                <p className="muted">Your browser needs a click before it plays sound.</p>
              </div>
            </div>
          ) : null}

          <div className="bottom-banners">
            {!solo.error && solo.formatProblem && (
              <div className="banner bottom format-warning" role="status">
                <span>⚠ {solo.formatProblem}</span>
                <button className="btn small ghost" onClick={() => solo.dismissFormatProblem()} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            )}
          </div>
          {dragging && (
            <div className="overlay drop">
              <h3>Drop to play here</h3>
            </div>
          )}
          <SubtitleLayer cues={subCues} playback={playback} offset={subOffset} look={subLook} />
          <div className="corner-stack">
            <div className="toast-stack">
              {toasts.map((t) => (
                <div key={t.id} className="toast">
                  {t.text}
                </div>
              ))}
            </div>
          </div>
        </div>

        {subsOpen && (
          <SubtitlesPanel
            session={null}
            itemId="alone"
            choice={subChoice}
            onChoose={chooseSub}
            nearby={solo.nearbySub}
            embedded={embeddedSubs.tracks}
            embeddedStatus={embeddedSubs.status}
            look={subLook}
            onLook={(l) => {
              setSubLook(l);
              saveSubStyle(l);
            }}
            offset={subOffset}
            onOffset={(s) => {
              if (!subName) return;
              saveSubOffset(subName, Math.round(s * 10) / 10);
              setSubOffsetTick((n) => n + 1);
            }}
            onClose={() => setSubsOpen(false)}
          />
        )}
        <SoloControls
          solo={solo}
          playback={playback}
          subtitles={subChoice.kind !== "off"}
          onSubtitles={() => setSubsOpen((o) => !o)}
          onToggle={() => togglePlay("play button")}
          onSeekBy={seekBy}
          onFullscreen={fullscreen}
          picture={pictureProps}
        />
      </div>
    </div>
  );
}

/** The bottom bar alone: the screen's bar without the sync readout, chat and playlist; previous and next are off. */
function SoloControls(props: {
  solo: SoloPlayer;
  playback: PlaybackSwitch;
  subtitles: boolean;
  onSubtitles: () => void;
  onToggle: () => void;
  onSeekBy: (seconds: number) => void;
  onFullscreen: () => void;
  picture: PictureProps | null;
}) {
  const { solo, playback } = props;
  const chapters = solo.inspection?.chapters ?? [];
  const [scrub, setScrub] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [pictureOpen, setPictureOpen] = useState(false);
  const closePicture = useCallback(() => setPictureOpen(false), []);
  useLightDismiss(pictureOpen, "picture", closePicture);
  const seekRef = useRef<HTMLInputElement>(null);
  const v = playback.video;
  const duration = playback.mediaDuration;
  const ready = playback.hasMedia;
  const playing = !v.paused;
  const pos = playback.position ?? 0;
  const muted = v.muted || v.volume === 0;
  const commit = () => {
    if (scrub !== null) solo.seek(scrub);
    setScrub(null);
  };
  const pictureOn = !!props.picture && !isDefaultView(props.picture.view);

  return (
    <div className="controls">
      <div className="seek-row">
        <span className="time mono" aria-label="Elapsed">
          {clockTime(scrub ?? pos)}
        </span>
        <div
          className="seek-wrap"
          onPointerMove={(e) => {
            const r = seekRef.current?.getBoundingClientRect();
            if (r) setHover(seekTimeAt(e.clientX - r.left, r.width, duration));
          }}
          onPointerLeave={() => setHover(null)}
        >
          <input
            ref={seekRef}
            className="seek"
            type="range"
            min={0}
            max={duration ?? 0}
            step={0.1}
            value={scrub ?? pos}
            disabled={!duration}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            aria-label="Seek"
            aria-valuetext={`${clockTime(scrub ?? pos)} of ${clockTime(duration)}`}
          />
          {(() => {
            const t = scrub ?? hover ?? (focused ? pos : null);
            const width = seekRef.current?.clientWidth ?? 0;
            if (t === null || !duration || width === 0) return null;
            return (
              <span className="seek-preview mono" style={{ left: seekXAt(t, width, duration) }} aria-hidden="true">
                {previewText(t, chapters)}
              </span>
            );
          })()}
          <ChapterMarks chapters={chapters} duration={duration} width={seekRef.current?.clientWidth ?? 0} />
        </div>
        <span className="time mono muted" aria-label="Duration">
          {clockTime(duration)}
        </span>
      </div>
      <div className="bar">
        <button
          className="btn icon ghost"
          onClick={props.onToggle}
          title={playing ? "Pause (Space or K)" : "Play (Space or K)"}
          aria-label={playing ? "Pause" : "Play"}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <button
          className="btn icon ghost"
          disabled={!ready}
          onClick={() => props.onSeekBy(-10)}
          title="Back 10 s (J)"
          aria-label="Back 10 seconds"
        >
          <Icon name="back10" />
        </button>
        <button
          className="btn icon ghost"
          disabled={!ready}
          onClick={() => props.onSeekBy(10)}
          title="Forward 10 s (L)"
          aria-label="Forward 10 seconds"
        >
          <Icon name="forward10" />
        </button>
        <button className="btn icon ghost" disabled title="Previous item (P)" aria-label="Previous item">
          <Icon name="previous" />
        </button>
        <button className="btn icon ghost" disabled title="Next item (N)" aria-label="Next item">
          <Icon name="next" />
        </button>
        <button
          className="btn icon ghost gap-left"
          onClick={() => (v.muted = !v.muted)}
          title={muted ? "Unmute (M)" : "Mute (M)"}
          aria-label={muted ? "Unmute" : "Mute"}
        >
          <Icon name={muted ? "volumeMuted" : v.volume < 0.5 ? "volumeLow" : "volumeHigh"} />
        </button>
        <input
          className="volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={v.muted ? 0 : v.volume}
          onChange={(e) => {
            v.volume = Number(e.target.value);
            v.muted = v.volume === 0;
          }}
          aria-label="Volume"
        />
        <span className="spacer" />
        <button
          className="btn icon ghost"
          disabled
          title="Audio track: browsers don't list a file's audio tracks yet (WEB-12.P4)"
          aria-label="Audio track"
        >
          <Icon name="audioTrack" />
        </button>
        <button
          className={`btn icon ghost${props.subtitles ? " on" : ""}`}
          data-pop="subs"
          onClick={props.onSubtitles}
          title="Subtitles: source, timing, look"
          aria-label="Subtitles"
        >
          <Icon name="subtitles" />
        </button>
        <span className="offset" data-pop="picture">
          <button
            className={`btn icon ghost ${pictureOn ? "on" : ""}`}
            onClick={() => setPictureOpen((o) => !o)}
            title="Picture and sound: zoom, aspect and fit"
            aria-label="Picture and sound"
            aria-expanded={pictureOpen}
          >
            <Icon name="pictureAndSound" />
          </button>
          {pictureOpen && (
            <div className="offset-pop card" role="dialog" aria-label="Picture and sound">
              <h3 className="pop-title">Picture and sound</h3>
              {props.picture ? <PicturePanel picture={props.picture} /> : <p className="muted small">Available once the file is ready.</p>}
              <p className="muted small">The personal sync offset is only for screens.</p>
            </div>
          )}
        </span>
        <button className="btn icon ghost" onClick={props.onFullscreen} title="Fullscreen (F)" aria-label="Fullscreen">
          <Icon name={document.fullscreenElement ? "exitFullScreen" : "fullScreen"} />
        </button>
      </div>
    </div>
  );
}

/** "Play a link" from the lobby: a direct link played alone. YouTube plays only in a screen on the web. */
export function PlayLinkDialog({ onPlay, onClose }: { onPlay: (url: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const link = soloLink(text);
  const url = link && "url" in link ? link.url : null;
  return (
    <Dialog title="Play a link" onClose={onClose}>
      <p className="muted small">A direct link to a video or audio file (MP4, WebM…). It plays only here, streamed from the source.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (url) onPlay(url);
        }}
      >
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://…" aria-label="Link" />
        {link && "error" in link && <p className="error-text small">{link.error}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!url}>
            Play
          </button>
        </div>
      </form>
    </Dialog>
  );
}
