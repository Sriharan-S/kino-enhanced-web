import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { diag, watchVideo } from "../core/diag";
import {
  DIRECTORY_JOIN,
  isMediaFile,
  probeLinkDuration,
  seekTimeAt,
  seekXAt,
  topLevelMedia,
  youTubeId,
  youTubeWatchUrl,
} from "../core/media";
import { load, store, type TheatreEntry } from "../core/net";
import { type ChatMessage, expectedAt, Features, type Item, Permissions, type ServerError } from "../core/protocol";
import { isGifLink } from "../core/chat";
import { chatColor, chatInitial, withAlpha } from "../core/chatColors";
import type { ScreenSession } from "../core/session";
import { MediaController } from "../player/controller";
import { corsFor, prepareLink } from "../player/links";
import { linkFallbackName } from "../core/link";
import type { PlaybackSwitch } from "../player/switch";
import { useLightDismiss, clockTime, Dialog, describeError, formatTime, useSubscribe } from "./common";
import { Icon } from "./Icon";
import { useVideoTaps } from "./videoTaps";
import { ChatPanel } from "./Chat";
import { ReadyBanner } from "./Ready";
import { SettingsDialog } from "./Settings";
import { RolesDialog } from "./Roles";
import { Ping, Viewers } from "./Viewers";
import { bindMediaSession } from "./mediaSession";
import { MAX_FLOATING_REACTIONS, REACTION_MS } from "../core/chat";
import { focusKind, resolveShortcut, VOLUME_STEP } from "../core/shortcuts";
import { StatusReporter } from "../core/sync";
import { decodeSubtitles, parseSubtitles, type Cue, type SubFormat } from "../core/subs";
import { type Chapter, chapterAt, chapterMarks } from "../core/chapters";
import {
  embeddedList,
  loadSubOffset,
  loadSubStyle,
  saveSubOffset,
  saveSubStyle,
  type SubChoice,
  SubtitleLayer,
  SubtitlesPanel,
  useEmbeddedSubs,
} from "./Subtitles";
import { effectiveSubChoice, subOffsetName, withChoice } from "../core/subChoice";
import {
  ASPECTS,
  clampView,
  DEFAULT_VIEW,
  FITS,
  pictureBox,
  resetView,
  saveView,
  saveVolume,
  savedVolume,
  viewFor,
  type ViewSettings,
} from "../core/view";
import { MIN_RESUME_S, mediaKey, resumePosition, SAVE_EVERY_MS, savePosition } from "../core/resume";
import { SYNC_DETAILS_KEY, syncDetailsShown } from "../core/release";

interface Props {
  session: ScreenSession;
  theatre: TheatreEntry;
  playback: PlaybackSwitch;
  onLeave: (reason?: string) => void;
  /** A file that was playing alone (C-13.22), offered to this screen once, as `carryIntoScreen` (core/solo.ts) says. */
  carry?: { file: File; addToPlaylist: boolean; openNow: boolean } | null;
  /** Opens the name dialog; the new name goes to the screen at once where the theatre supports it (C-3.2). */
  onRename?: () => void;
}

/** Chat pop-ups shown at once over the video (C-18.8). */
const MAX_POPS = 3;

/** How long a click on the video waits to see whether it becomes a double-click. */
const DOUBLE_CLICK_MS = 250;

/** In fullscreen the bars fade after this long without mouse, touch or keyboard input, while playing (C-12.13). */
const HIDE_CONTROLS_MS = 3000;

/** Held seek keys step at most this often. */
const SEEK_REPEAT_MS = 250;

export function ScreenView({ session: s, theatre, playback, onLeave, carry, onRename }: Props) {
  const controller = useMemo(() => new MediaController(s, playback), [s, playback]);
  const [, setVersion] = useState(0);
  const [tab, setTab] = useState<"viewers" | "playlist" | "chat">("viewers");
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [unread, setUnread] = useState(0);
  const [floating, setFloating] = useState<{ id: number; name: string; emoji: string; left: number }[]>([]);
  const [pops, setPops] = useState<ChatMessage[]>([]);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragCount, setDragCount] = useState(0); // how many things are being dragged (folders count as one)
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  // Dialogs are drawn over the page, not inside the fullscreen video: opening one leaves fullscreen, or it would be
  // invisible (and every shortcut off while it is open).
  const dialogOpen = inviteOpen || settingsOpen || rolesOpen || linkOpen;
  // Only screen.invite holders see the code (C-6.11): losing it closes the invite panel.
  const canInvite = s.canInvite;
  useEffect(() => {
    if (inviteOpen && !canInvite) setInviteOpen(false);
  }, [inviteOpen, canInvite]);
  useEffect(() => {
    if (dialogOpen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [dialogOpen]);
  const stageRef = useRef<HTMLDivElement>(null);
  const popsRef = useRef<HTMLDivElement>(null);
  // The pointer near the chat pop-ups shows their mute icons (no state: a class on the stack).
  const onPopsPointer = (e: React.PointerEvent) => {
    const el = popsRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const near =
      e.clientX >= r.left - POPS_NEAR_PX &&
      e.clientX <= r.right + POPS_NEAR_PX &&
      e.clientY >= r.top - POPS_NEAR_PX &&
      e.clientY <= r.bottom + POPS_NEAR_PX;
    el.classList.toggle("near", near);
  };
  const boxRef = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);
  // Subtitles (C-17): a choice per item, shared files' lines once downloaded, the look and offsets (this device only).
  const [subChoices, setSubChoices] = useState<Record<string, SubChoice>>({});
  const [sharedCues, setSharedCues] = useState<Record<string, Cue[]>>({});
  const [subsOpen, setSubsOpen] = useState(false);
  const [subLook, setSubLook] = useState(loadSubStyle);
  const [subOffsetTick, setSubOffsetTick] = useState(0);
  const idleRef = useRef(false);
  idleRef.current = idle;
  const wokeByTap = useRef(false);

  useSubscribe(s.changed);

  // The remembered personal offset applies from the start (C-11.20).
  useMemo(() => (s.engine.personalOffsetMs = savedOffset()), [s]);

  useEffect(() => {
    controller.onChange = () => setVersion((v) => v + 1);
    return () => controller.dispose();
  }, [controller]);
  // A file opened alone before this screen: offered once, with "open now" (added only to an empty playlist).
  const carried = useRef(carry);
  useEffect(() => {
    const c = carried.current;
    carried.current = null;
    if (c) void controller.offerFiles([c.file], c.addToPlaylist, c.openNow);
  }, [controller]);

  // Mount the shared <video> element.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.prepend(playback.video);
    box.prepend(playback.youtube.element);
    const unwatch = watchVideo(playback.video);
    const v = playback.video;
    v.volume = savedVolume();
    const follow = () => {
      playback.youtube.setVolume(v.volume, v.muted);
      saveVolume(v.volume);
    };
    v.addEventListener("volumechange", follow);
    follow();
    return () => {
      v.removeEventListener("volumechange", follow);
      playback.youtube.element.remove();
      unwatch();
      playback.video.remove();
    };
  }, [playback]);

  const toast = useCallback((text: string) => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]); // at most 3, as on Windows
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  useEffect(() => {
    playback.onPlayBlocked = () => setBlocked(true);
    const unbindMedia = bindMediaSession(s, () => s.screen?.name ?? "Kino");
    const offs = [
      s.closed.on((reason) => onLeave(reason)),
      s.error.on((e: ServerError) => toast(describeError(e.code, e.message))),
      // Reactions float over the video for 3 s, at most 6 at once, and are never stored (C-18.3.2).
      s.reaction.on((r) => {
        if (s.quiet.hidden(r.from)) return;
        const id = Math.random();
        setFloating((f) => [...f.slice(-(MAX_FLOATING_REACTIONS - 1)), { id, name: r.name, emoji: r.emoji, left: 8 + Math.random() * 70 }]);
        setTimeout(() => setFloating((f) => f.filter((x) => x.id !== id)), REACTION_MS);
      }),
      // Unread messages from others while the Chat tab is hidden (C-18.1).
      s.chatReceived.on((m) => {
        if (m.kind === "system" || m.from === s.self?.id || s.quiet.hidden(m.from)) return;
        const chatShown = tabRef.current === "chat" && !document.fullscreenElement;
        if (tabRef.current !== "chat") setUnread((n) => n + 1);
        // Pop-ups over the video, bottom right, also in fullscreen, unless the chat is in view or they're muted here
        // (C-18.8): at most 3, for 6 s (a GIF 8 s).
        if (chatShown || s.quiet.silenced(m.from)) return;
        setPops((p) => [...p.filter((x) => x.id !== m.id).slice(-(MAX_POPS - 1)), m]);
        setTimeout(() => setPops((p) => p.filter((x) => x.id !== m.id)), m.kind === "gif" ? 8000 : 6000);
      }),
    ];
    const onPlaying = () => setBlocked(false);
    playback.video.addEventListener("playing", onPlaying);
    return () => {
      offs.forEach((o) => o());
      unbindMedia();
      playback.onPlayBlocked = null;
      playback.video.removeEventListener("playing", onPlaying);
    };
  }, [s, playback, onLeave, toast]);

  // Picture settings (C-16.1 to C-16.3, C-16.6): this device only, remembered as defaults or for one file.
  const viewKey = s.currentItem ? mediaKey(s.currentItem) : null;
  const [picture, setPicture] = useState(() => viewFor(viewKey));
  const shownKey = useRef(viewKey);
  if (shownKey.current !== viewKey) {
    shownKey.current = viewKey;
    setPicture(viewFor(viewKey));
  }
  const pictureFor = s.currentItem && s.currentItem.kind !== "youtube" ? viewKey : null;
  const changePicture = useCallback(
    (v: Partial<ViewSettings>, perFile?: boolean) =>
      setPicture((p) => {
        const next = { view: clampView({ ...p.view, ...v }), perFile: perFile ?? p.perFile };
        saveView(viewKey, next.view, next.perFile);
        return next;
      }),
    [viewKey],
  );
  const resetPicture = useCallback(() => setPicture((p) => ({ view: resetView(viewKey, p.perFile), perFile: false })), [viewKey]);
  usePictureBox(boxRef, playback.video, picture.view);
  const resume = useResume(s, playback, viewKey, s.can(Permissions.PlaybackSeek));
  useWakeLock(s.engine.anchor?.state === "playing");

  const canToggle = s.can(Permissions.PlaybackToggle);
  const canSeek = s.can(Permissions.PlaybackSeek);
  const canAdd = s.can(Permissions.PlaylistAdd);
  const canAddLink = s.can(Permissions.PlaylistAddExternal);
  const canSkip = s.can(Permissions.PlaybackSkip);
  const item = s.currentItem;
  const connected = s.viewers.filter((v) => v.connected !== false).length;
  // The choice for this item (C-17.9): a shared file that was unshared falls back to Off (C-17.7); with no choice yet,
  // the file's forced or default text track shows, as on Windows (C-17.4).
  const embeddedSource = item && item.kind === "local" ? controller.embeddedFor(item) : null;
  const preChoice = item ? subChoices[item.id] : undefined;
  const firstPass = effectiveSubChoice(
    preChoice,
    s.subs.map((x) => x.id),
    embeddedList(embeddedSource),
  );
  const embeddedSubs = useEmbeddedSubs(embeddedSource, firstPass.kind === "embedded" ? firstPass.track : null);
  const subChoice: SubChoice = item ? firstPass : { kind: "off" };
  const subName = subOffsetName(subChoice, (id) => s.subs.find((x) => x.id === id)?.name ?? null, item?.name ?? null);
  const subCues =
    subChoice.kind === "own"
      ? subChoice.cues
      : subChoice.kind === "shared"
        ? (sharedCues[subChoice.id] ?? null)
        : subChoice.kind === "embedded"
          ? embeddedSubs.cues
          : null;
  void subOffsetTick; // re-read the offset after a change
  const subOffset = subName ? loadSubOffset(subName) : 0;
  const chooseSub = (c: SubChoice) => item && setSubChoices((all) => withChoice(all, item.id, c));
  // Chat and playlist from the bottom bar: the side panel isn't in fullscreen, so leave it first.
  const showTab = (t: "viewers" | "playlist" | "chat") => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setTab(t);
    openPanel(true);
    if (t === "chat") setUnread(0);
  };
  // The side panel opens from the tabs in the controls and closes with its ✕ (C-23.7.6; no rail beside the video since
  // 2026-12-08, the owner's request).
  const [panelOpen, setPanelOpen] = useState(() => load(PANEL_KEY) !== "0");
  const openPanel = (open: boolean) => {
    setPanelOpen(open);
    store(PANEL_KEY, open ? null : "0");
  };

  const togglePlay = useCallback(
    (via: string) => {
      if (!s.can(Permissions.PlaybackToggle) || !s.currentItem) return;
      diag.add("ui", `play/pause (${via})`);
      if (s.engine.anchor?.state === "playing") s.pause();
      else s.play();
    },
    [s],
  );

  // Repeated presses add up even before the theatre's new anchors arrive: for 2 s after a press, the next one builds
  // on its target. (Checking the anchor's seq instead lost a press whenever the first seek's anchor arrived between
  // two later presses.)
  const pendingSeek = useRef<{ target: number; at: number } | null>(null);
  const seekBy = useCallback(
    (delta: number) => {
      const a = s.engine.anchor;
      if (!s.can(Permissions.PlaybackSeek) || !a) return;
      const now = performance.now();
      const p = pendingSeek.current;
      const base =
        p && now - p.at < 2000 ? p.target + (a.state === "playing" ? (now - p.at) / 1000 : 0) : expectedAt(a, s.clock.theatreNowMs);
      const target = Math.max(0, base + delta);
      diag.add("ui", `seek by ${delta} s → ${target.toFixed(2)}`);
      pendingSeek.current = { target, at: now };
      s.seek(target);
    },
    [s],
  );

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen();
  }, []);

  // A click on the picture plays or pauses, but only once it's clear it isn't the first half of a double-click
  // (fullscreen): otherwise a double-click would send play and pause to everyone.
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A click on the picture: the <video>, or the YouTube area (its frame ignores the mouse, so the box gets it). */
  const onPicture = useCallback(
    (t: EventTarget) =>
      t === playback.video ||
      (playback.usingYouTube &&
        t instanceof Element &&
        !!t.closest(".yt-box, .video-box") &&
        !t.closest(".banner, .overlay, .toast-stack, button")),
    [playback],
  );
  // Touch and pen (C-12.8): a tap plays or pauses once no second tap follows, a double tap is fullscreen, and in
  // fullscreen a tap while the bars are hidden only brings them back. The mouse keeps the click handling below.
  const taps = useVideoTaps({
    onPicture: onPicture,
    barsHidden: () => idleRef.current,
    tap: () => togglePlay("tap on the video"),
    doubleTap: () => fullscreen(),
  });
  const onVideoClick = useCallback(
    (e: React.MouseEvent) => {
      if (!onPicture(e.target)) return;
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
    [onPicture, togglePlay, taps],
  );
  useEffect(() => () => void (clickTimer.current && clearTimeout(clickTimer.current)), []);

  // A shared subtitle file is downloaded once it's chosen (C-17.8).
  const sharedId = subChoice.kind === "shared" ? subChoice.id : null;
  useEffect(() => {
    if (!sharedId || sharedCues[sharedId]) return;
    const meta = s.subs.find((x) => x.id === sharedId);
    if (!meta) return;
    let gone = false;
    void s
      .downloadSubtitle(meta)
      .then((bytes) => {
        if (gone) return;
        // SSA is read as ASS (the same layout; Windows shares .ssa files as "ssa").
        const format: SubFormat =
          meta.format === "ssa" ? "ass" : ((["srt", "vtt", "ass"].includes(meta.format) ? meta.format : "srt") as SubFormat);
        setSharedCues((all) => ({ ...all, [sharedId]: parseSubtitles(decodeSubtitles(bytes), format) }));
      })
      .catch((e: Error) => toast(`Couldn't load the subtitles: ${e.message}`));
    return () => {
      gone = true;
    };
  }, [sharedId, sharedCues, s, toast]);
  // A subtitle file named after this item's file, offered with it, is listed as a choice, not turned on (C-17.2).
  const nearbySub = item && item.kind === "local" ? controller.subtitleFor(item) : null;

  // Fullscreen controls (C-12.13): the bars lie over the picture and fade after 3 s without input while playing, and
  // the pointer hides with them. They stay while the pointer is on them, while Picture and sound or Subtitles is open, and while
  // paused (checked again every second).
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerOnBars = useRef(false);
  const wake = useCallback(() => {
    setIdle(false);
    if (idleTimer.current) clearTimeout(idleTimer.current);
    const check = () => {
      const stage = stageRef.current;
      idleTimer.current = null;
      if (!stage || document.fullscreenElement !== stage) return; // windowed: the bars always show
      const playing = s.engine.anchor?.state === "playing";
      const busy = pointerOnBars.current || !!stage.querySelector(".offset-pop, .subs-pop"); // a panel open on the bar
      if (playing && !busy) setIdle(true);
      else idleTimer.current = setTimeout(check, 1000);
    };
    idleTimer.current = setTimeout(check, HIDE_CONTROLS_MS);
  }, [s]);
  useEffect(() => {
    const onFullscreen = () => wake();
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [wake]);
  const onStagePointer = (e: React.PointerEvent) => {
    pointerOnBars.current = e.target instanceof Element && !!e.target.closest(".topbar, .controls");
    if (e.type === "pointerdown") wokeByTap.current = idleRef.current; // that tap only brings the bars back
    wake();
  };
  // Paused by anyone (or the item ended): the bars come back and stay (C-12.13).
  useEffect(
    () =>
      s.ticked.on(() => {
        if (idleRef.current && s.engine.anchor?.state !== "playing") wake();
      }),
    [s, wake],
  );

  // Keyboard shortcuts (C-12.7, core/shortcuts.ts): whatever has focus, except text entry. A focused button keeps
  // Space and Enter (so the play button isn't pressed twice); a focused list or other slider keeps its arrows.
  const lastSeekKey = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector(".dialog")) return; // a dialog is open: its keys are its own
      const target = e.target instanceof Element ? e.target : null;
      const focus = focusKind(target, stageRef.current?.querySelector(".controls .seek") ?? null);
      if (focus !== "text") wake(); // any key brings the fullscreen controls back
      const shortcut = resolveShortcut(e.key, focus, e.repeat);
      if (!shortcut) return;
      e.preventDefault();
      const v = playback.video;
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
        case "next":
          if (s.can(Permissions.PlaybackSkip)) s.skip(true);
          break;
        case "previous":
          if (s.can(Permissions.PlaybackSkip)) s.skip(false);
          break;
        case "restart":
          if (s.can(Permissions.PlaybackSeek) && s.engine.anchor) {
            diag.add("ui", "restart (key home)");
            pendingSeek.current = { target: 0, at: performance.now() }; // the next arrow builds on the restart
            s.seek(0);
          }
          break;
        case "none":
          break;
      }
      setVersion((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s, togglePlay, seekBy, fullscreen, playback, wake]);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.types.includes(PLAYLIST_ROW)) return; // a playlist row being reordered
    const files = await droppedFiles(e.dataTransfer);
    if (files.length === 0) return;
    // One video or audio file while the current item needs your copy: it becomes your copy (C-13.6). A lone subtitle
    // (or anything else) goes through the usual offer, which knows what to do with it.
    if (item?.kind === "local" && controller.currentNeedsFile && files.length === 1 && isMediaFile(files[0]!.name))
      void controller.pickFor(item.id, files[0]!);
    else void controller.offerFiles(files, canAdd, !item);
  };

  const pickFiles = (multiple: boolean, then: (files: File[]) => void) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = "video/*,audio/*,.mkv,.mov,.avi,.ts,.m2ts,.flac,.opus";
    input.onchange = () => then([...(input.files ?? [])]);
    input.click();
  };

  /** A folder: its top-level media files, in natural order (C-13.2). */
  const pickFolder = (then: (files: File[]) => void) => {
    const input = document.createElement("input");
    input.type = "file";
    input.webkitdirectory = true;
    input.onchange = () => {
      const all = [...(input.files ?? [])].map((f) => ({ name: f.name, path: f.webkitRelativePath || f.name, file: f }));
      const subs = all.filter((x) => x.path.split("/").filter(Boolean).length <= 2 && /\.(srt|vtt|ass|ssa)$/i.test(x.name));
      then([...topLevelMedia(all).map((x) => x.file), ...subs.map((x) => x.file)]);
    };
    input.click();
  };

  /**
   * One link, either added at the end or opened now. A direct link's server is asked first: the file's name (via
   * /api/link), whether it allows this page (CORS), and its length, so it can auto-advance (C-14.3).
   */
  const addLink = async (it: { kind: "url" | "youtube"; name: string; duration: null; url: string }, now: boolean) => {
    setLinkOpen(false);
    let item: typeof it | (Omit<typeof it, "duration"> & { duration: number | null });
    if (it.kind === "youtube") item = { ...it, name: await youTubeTitle(it.url, it.name) };
    else {
      const p = await prepareLink(it.url);
      const fromHeader = p.inspection?.header?.duration;
      const duration = fromHeader ? Math.round(fromHeader * 1000) / 1000 : await probeLinkDuration(it.url, corsFor(it.url, p.facts));
      item = { ...it, name: p.name, duration };
    }
    if (now || !s.currentItem) s.load(item);
    else s.addToPlaylist([item]);
  };

  const startClick = () => {
    setBlocked(false);
    if (playback.usingYouTube) playback.youtube.playFromGesture();
    else void playback.video.play().catch(() => setBlocked(true));
  };

  const hold = s.hold;

  return (
    <div
      className={`screen${panelOpen ? "" : " panel-closed"}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return; // a playlist row being reordered, or text
        e.preventDefault();
        setDragCount(e.dataTransfer.items.length);
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
      onDrop={onDrop}
    >
      <div className={`stage${idle ? " idle" : ""}`} ref={stageRef} onPointerMove={onStagePointer} onPointerDown={onStagePointer}>
        <div className="topbar">
          <div className="top-left">
            <div className="title" title={item?.name}>
              {item?.name ?? "Nothing playing"}
            </div>
          </div>
          <div className="screen-line room-pill">
            <span className={`dot ${s.reconnecting ? "warn" : "ok"}`} aria-hidden="true" />
            <span className="screen-name" data-code={s.code} title={s.canInvite ? `Screen code ${s.code}` : undefined}>
              {s.screen?.visibility === "private" && (
                <span title="Private screen" className="lock">
                  <Icon name="lock" size={16} />
                </span>
              )}
              {s.screen?.name}
            </span>
            <button className="link" onClick={() => showTab("viewers")} title="Show viewers">
              {connected} viewer{connected === 1 ? "" : "s"}
            </button>
            <span className="pill-extra" title="Round trip to the theatre">
              <Ping rtt={Number.isFinite(s.clock.rttMs) ? s.clock.rttMs : null} />
            </span>
            <span className="pill-extra">{theatre.name}</span>
            {s.reconnecting && <span className="reconnecting">Reconnecting…</span>}
          </div>
          <div className="top-actions">
            {/* For everyone: without permission the settings are read-only, and Diagnostics is there too. */}
            <button
              className="btn icon"
              onClick={() => setSettingsOpen(true)}
              title="Screen settings and diagnostics"
              aria-label="Screen settings"
            >
              <Icon name="settings" />
            </button>
            <button className="btn leave-btn" onClick={() => onLeave()} title="Leave the screen">
              <Icon name="leave" size={20} />
              Leave
            </button>
          </div>
        </div>

        <div
          className="video-box"
          ref={boxRef}
          onDoubleClick={(e) => !taps.fromTouch(e) && onPicture(e.target) && fullscreen()}
          onClick={onVideoClick}
          {...taps.handlers}
          onPointerMove={(e) => {
            taps.handlers.onPointerMove(e);
            onPopsPointer(e);
          }}
          onPointerLeave={() => popsRef.current?.classList.remove("near")}
        >
          {hold && hold.length > 0 && (
            <div className="banner">
              <span>⏸ Waiting for {hold.join(", ")}</span>
              {canToggle && (
                <button className="btn small" onClick={s.releaseHold}>
                  Resume anyway
                </button>
              )}
            </div>
          )}
          <ReadyBanner session={s} top={hold?.length ? 60 : 12} />

          {!item ? (
            <div className="overlay">
              <div className="box">
                {canAdd || canAddLink ? (
                  <>
                    <h3>Pick something to watch</h3>
                    <p className="muted">
                      Open a video file from this device (or drop it here), or paste a link. Everyone plays their own copy.
                    </p>
                    <div className="row" style={{ justifyContent: "center" }}>
                      {canAdd && (
                        <button
                          className="btn primary"
                          onClick={() => pickFiles(true, (f) => void controller.offerFiles(f, true, f.length === 1))}
                        >
                          Open files…
                        </button>
                      )}
                      {canAddLink && (
                        <button className="btn" onClick={() => setLinkOpen(true)}>
                          Add a link…
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <h3>Waiting for the host</h3>
                    <p className="muted">Nothing is playing yet.</p>
                  </>
                )}
              </div>
            </div>
          ) : controller.error ? (
            <div className="overlay">
              <div className="box">
                <h3>Can't play here</h3>
                <p>{controller.error}</p>
                {item.kind === "local" && (
                  <button className="btn" onClick={() => pickFiles(false, (f) => f[0] && void controller.pickFor(item.id, f[0]))}>
                    Choose another copy…
                  </button>
                )}
              </div>
            </div>
          ) : controller.currentNeedsFile ? (
            <div className="overlay">
              <div className="box">
                <h3>Choose your copy</h3>
                <p>
                  <strong>{item.name}</strong>
                  {item.duration !== null && <span className="muted"> · {formatTime(item.duration)}</span>}
                </p>
                <p className="muted small">Kino never sends video. Pick your own copy of this file, or drop it here.</p>
                <p className="muted small">Browsers forget the files you chose when the page reloads, so choose it again after a reload.</p>
                <button className="btn primary" onClick={() => pickFiles(false, (f) => f[0] && void controller.pickFor(item.id, f[0]))}>
                  Choose file…
                </button>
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

          {/* Bottom of the video: one column, so several notices stack instead of overlapping. */}
          <div className="bottom-banners">
            {controller.notice && <div className="banner bottom">{controller.notice}</div>}
            {resume.offer !== null && !controller.error && (
              <div className="banner bottom resume-offer" role="status">
                <span>You were at {formatTime(resume.offer)} last time.</span>
                <button className="btn small primary" onClick={resume.accept}>
                  Resume from {formatTime(resume.offer)}
                </button>
                <button className="btn small ghost" onClick={resume.dismiss} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            )}
            {!controller.error && (controller.formatWarning ?? controller.currentFormatProblem) && (
              <div className="banner bottom format-warning" role="status">
                <span>⚠ {controller.formatWarning ?? controller.currentFormatProblem}</span>
                <button className="btn small ghost" onClick={() => controller.dismissFormatWarning()} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            )}
            {s.fileMismatch && !controller.error && (
              <div className="banner bottom" style={{ borderColor: "var(--warn)" }}>
                ⚠ Your file's length differs from the host's; it may not line up.
              </div>
            )}
          </div>
          {dragging && (
            <div className="overlay drop">
              <h3>
                Drop to{" "}
                {controller.currentNeedsFile && dragCount === 1
                  ? "use as your copy"
                  : canAdd
                    ? dragCount > 1
                      ? `add ${dragCount} to the playlist`
                      : "add to the playlist"
                    : "match with the playlist"}
              </h3>
            </div>
          )}
          {item && item.kind !== "youtube" && <SubtitleLayer cues={subCues} playback={playback} offset={subOffset} look={subLook} />}
          <div className="reactions-layer" aria-hidden="true">
            {floating.map((r) => (
              <div key={r.id} className="float-reaction" style={{ left: `${r.left}%` }}>
                <span className="emoji">{r.emoji}</span>
                <span className="who">{r.name}</span>
              </div>
            ))}
          </div>
          {/* Bottom right: notices, and under them others' chat messages and GIFs (C-18.8), never overlapping. */}
          <div className="corner-stack">
            <div className="toast-stack">
              {toasts.map((t) => (
                <div key={t.id} className="toast">
                  {t.text}
                </div>
              ))}
            </div>
            <ChatPops
              session={s}
              popsRef={popsRef}
              pops={pops.filter((m) => !s.quiet.silenced(m.from))}
              onOpen={() => {
                setPops([]);
                showTab("chat");
              }}
            />
          </div>
        </div>

        {subsOpen && item && item.kind !== "youtube" && (
          <SubtitlesPanel
            session={s}
            itemId={item.id}
            choice={subChoice}
            onChoose={chooseSub}
            nearby={nearbySub}
            embedded={embeddedSubs.tracks}
            embeddedStatus={embeddedSubs.status}
            look={subLook}
            onLook={(l) => {
              setSubLook(l);
              saveSubStyle(l);
            }}
            offset={subOffset}
            onOffset={(v) => {
              if (!subName) return;
              saveSubOffset(subName, Math.round(v * 10) / 10);
              setSubOffsetTick((n) => n + 1);
            }}
            onClose={() => setSubsOpen(false)}
          />
        )}
        <Controls
          session={s}
          playback={playback}
          subtitles={item && item.kind !== "youtube" ? subChoice.kind !== "off" : null}
          onSubtitles={() => setSubsOpen((o) => !o)}
          canToggle={canToggle && !!item}
          canSeek={canSeek && !!item}
          canSkip={canSkip}
          unread={unread}
          onToggle={() => togglePlay("play button")}
          onSeekBy={seekBy}
          onFullscreen={fullscreen}
          panel={{
            open: panelOpen,
            tab,
            viewers: s.viewers.filter((v) => v.connected !== false).length,
            playlist: s.playlist.length,
            unread,
            onTab: showTab,
          }}
          picture={pictureFor ? { ...picture, change: changePicture, reset: resetPicture } : null}
          chapters={item && item.kind === "local" ? controller.chaptersFor(item) : NO_CHAPTERS}
        />
      </div>

      <nav
        className="tabs rail"
        role="tablist"
        aria-label="Side panel"
        aria-orientation="vertical"
        onKeyDown={(e) => {
          // Arrow keys move between the tabs (C-23.7.6).
          const order = ["viewers", "playlist", "chat"] as const;
          const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = order[(order.indexOf(tab) + step + order.length) % order.length]!;
          showTab(next);
          (e.currentTarget.querySelector(`[data-tab=${next}]`) as HTMLElement | null)?.focus();
        }}
      >
        {(
          [
            [
              "viewers",
              "Viewers",
              panelOpen && tab === "viewers" ? "viewersFilled" : "viewers",
              s.viewers.filter((v) => v.connected !== false).length,
              false,
            ],
            ["playlist", "Playlist", "playlist", s.playlist.length, false],
            ["chat", "Chat", panelOpen && tab === "chat" ? "chatFilled" : "chat", unread, true],
          ] as const
        ).map(([key, label, icon, count, alert]) => (
          <button
            key={key}
            data-tab={key}
            role="tab"
            aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1}
            className={`rail-item${tab === key && panelOpen ? " active" : ""}`}
            onClick={() => showTab(key)}
            title={label}
          >
            <span className="rail-label">
              {label}
              {count > 0 && !alert && <span className="rail-count"> {count > 99 ? "99+" : count}</span>}
            </span>
            <span className="rail-icon">
              <Icon name={icon} />
              {count > 0 && alert && <span className="unread">{count > 99 ? "99+" : count}</span>}
            </span>
          </button>
        ))}
      </nav>
      <aside className="side" id="side-panel" hidden={!panelOpen}>
        <div className="side-head">
          <h2 className="side-title">{tab === "viewers" ? "Viewers" : tab === "playlist" ? "Playlist" : "Chat"}</h2>
          <button
            className="btn icon ghost side-close"
            onClick={() => openPanel(false)}
            title="Close the side panel"
            aria-label="Close the side panel"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="side-body chat-body" style={{ display: tab === "chat" ? undefined : "none" }}>
          <ChatPanel session={s} active={tab === "chat"} />
        </div>
        <div className="side-body" style={{ display: tab === "chat" ? "none" : undefined }}>
          {tab === "viewers" ? (
            <Viewers
              session={s}
              onOpenRoles={() => setRolesOpen(true)}
              onInvite={() => setInviteOpen(true)}
              onRename={onRename && s.supports(Features.NameSet) ? onRename : undefined}
            />
          ) : (
            <Playlist
              session={s}
              controller={controller}
              onAddFiles={() => pickFiles(true, (f) => void controller.offerFiles(f, true))}
              onAddFolder={() => pickFolder((f) => void controller.offerFiles(f, true))}
              onAddLink={() => setLinkOpen(true)}
              onOpenFile={() => pickFiles(false, (f) => f[0] && void controller.offerFiles(f, true, true))}
              onMatchFiles={() => pickFiles(true, (f) => void controller.matchFiles(f))}
              onMatchFolder={() => pickFolder((f) => void controller.matchFiles(f))}
              onPickFor={(it) => pickFiles(false, (f) => f[0] && void controller.pickFor(it.id, f[0]))}
            />
          )}
        </div>
      </aside>

      {rolesOpen && <RolesDialog session={s} onClose={() => setRolesOpen(false)} />}
      {settingsOpen && s.screen && <SettingsDialog session={s} onClose={() => setSettingsOpen(false)} />}
      {inviteOpen && s.canInvite && <InviteDialog session={s} theatre={theatre} onClose={() => setInviteOpen(false)} />}
      {linkOpen && (
        <LinkDialog
          canExternal={s.can(Permissions.PlaylistAddExternal)}
          onClose={() => setLinkOpen(false)}
          onAdd={(it, now) => void addLink(it, now)}
        />
      )}
    </div>
  );
}

function Controls(props: {
  session: ScreenSession;
  playback: PlaybackSwitch;
  canToggle: boolean;
  canSeek: boolean;
  canSkip: boolean;
  unread: number;
  /** null: no subtitles for this item (nothing loaded, or YouTube); true: some are showing. */
  subtitles: boolean | null;
  onSubtitles: () => void;
  onToggle: () => void;
  onSeekBy: (seconds: number) => void;
  onFullscreen: () => void;
  /** The side panel's tabs, at the right of the controls (owner request 2026-12-08: no rail beside the video). */
  panel: PanelTabs;
  /** The picture settings, or null when they don't apply (no item, or YouTube). */
  picture: PictureProps | null;
  /** The file's chapters (C-12.12): marks on the seek bar, titles in its preview. */
  chapters: Chapter[];
}) {
  const { session: s, playback, canToggle, canSeek, canSkip } = props;
  useSubscribe(s.ticked);
  const [scrub, setScrub] = useState<number | null>(null);
  const [, setNative] = useState(false); // re-render when YouTube's controls are toggled
  const [hover, setHover] = useState<number | null>(null); // the time under the pointer
  const [focused, setFocused] = useState(false);
  const seekRef = useRef<HTMLInputElement>(null);
  const v = playback.video;
  const duration = playback.mediaDuration ?? s.currentItem?.duration ?? null;
  const anchor = s.engine.anchor;
  const playing = anchor?.state === "playing";
  const pos = playback.position ?? (anchor ? expectedAt(anchor, s.clock.theatreNowMs) : 0);
  const st = s.engine.status;
  const driftMs = Math.round(st.drift * 1000);
  // The drift and speed numbers are for diagnosis (C-20.8): on or off in Picture and sound.
  const [details, setDetails] = useState(() => syncDetailsShown(load(SYNC_DETAILS_KEY)));
  const showDetails = (on: boolean) => {
    setDetails(on);
    store(SYNC_DETAILS_KEY, on ? "1" : "0");
  };
  const quietInSync = !details && (st.zone === "inSync" || st.zone === "host");
  const index = s.playlist.findIndex((i) => i.id === s.currentItem?.id);
  const muted = v.muted || v.volume === 0;
  const commit = () => {
    if (scrub !== null) s.seek(scrub);
    setScrub(null);
  };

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
            style={{ "--pct": `${duration ? (Math.min(scrub ?? pos, duration) / duration) * 100 : 0}%` } as React.CSSProperties}
            type="range"
            min={0}
            max={duration ?? 0}
            step={0.1}
            value={scrub ?? pos}
            disabled={!canSeek || !duration}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            aria-label="Seek"
            aria-valuetext={`${clockTime(scrub ?? pos)} of ${clockTime(duration)}`}
          />
          {(() => {
            // Hover (C-12.4), else the drag, else the focused value.
            const t = scrub ?? hover ?? (focused ? pos : null);
            const width = seekRef.current?.clientWidth ?? 0;
            if (t === null || !duration || width === 0) return null;
            return (
              <span className="seek-preview mono" style={{ left: seekXAt(t, width, duration) }} aria-hidden="true">
                {previewText(t, props.chapters)}
              </span>
            );
          })()}
          <ChapterMarks chapters={props.chapters} duration={duration} width={seekRef.current?.clientWidth ?? 0} />
        </div>
        <span className="time mono muted" aria-label="Duration">
          {clockTime(duration)}
        </span>
      </div>
      <div className="bar">
        <button
          className={`btn play-main${playing ? " playing" : ""}`}
          disabled={!canToggle}
          onClick={props.onToggle}
          title={
            canToggle
              ? playing
                ? "Pause (Space or K)"
                : "Play (Space or K)"
              : s.currentItem
                ? "Only the host, or someone they allow, can play and pause"
                : "Open something to watch first"
          }
          aria-label={playing ? "Pause" : "Play"}
        >
          <Icon name={playing ? "pause" : "play"} size={28} />
        </button>
        <button
          className="btn icon ghost"
          disabled={!canSeek}
          onClick={() => props.onSeekBy(-10)}
          title="Back 10 s (J)"
          aria-label="Back 10 seconds"
        >
          <Icon name="back10" />
        </button>
        <button
          className="btn icon ghost"
          disabled={!canSeek}
          onClick={() => props.onSeekBy(10)}
          title="Forward 10 s (L)"
          aria-label="Forward 10 seconds"
        >
          <Icon name="forward10" />
        </button>
        <button
          className="btn icon ghost"
          disabled={!canSkip || index <= 0}
          onClick={() => s.skip(false)}
          title="Previous item (P)"
          aria-label="Previous item"
        >
          <Icon name="previous" />
        </button>
        <button
          className="btn icon ghost"
          disabled={!canSkip || index < 0 || index >= s.playlist.length - 1}
          onClick={() => s.skip(true)}
          title="Next item (N)"
          aria-label="Next item"
        >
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
          style={{ "--pct": `${(v.muted ? 0 : v.volume) * 100}%` } as React.CSSProperties}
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
        {!quietInSync && zoneText(st.zone, st.drift) && (
          <span className="sync-readout" title={details ? "Sync status: drift from the shared timeline and current speed" : "Sync status"}>
            {zoneText(st.zone, st.drift)}
            {details && ["inSync", "correcting", "host", "settling"].includes(st.zone) ? ` · ${driftMs >= 0 ? "+" : ""}${driftMs} ms` : ""}
            {details && st.rate !== 1 ? ` · ${(st.rate * 100).toFixed(1)}%` : ""}
          </span>
        )}
        <span className="spacer" />
        <PanelTabButtons {...props.panel} />
        {playback.usingYouTube ? (
          <button
            className={`btn icon ghost${playback.youtube.nativeControls ? " on" : ""}`}
            onClick={() => void playback.youtube.setNativeControls(!playback.youtube.nativeControls).then(() => setNative((n) => !n))}
            title="YouTube's own controls on this device: its gear sets the quality (YouTube doesn't let other sites set it)"
            aria-label="YouTube's controls"
            aria-pressed={playback.youtube.nativeControls}
          >
            <Icon name="settings" />
          </button>
        ) : (
          <button
            className="btn icon ghost"
            disabled
            title="Audio track: browsers don't list a file's audio tracks yet (WEB-12.P4)"
            aria-label="Audio track"
          >
            <Icon name="audioTrack" />
          </button>
        )}
        <button
          className={`btn icon ghost${props.subtitles ? " on" : ""}`}
          data-pop="subs"
          disabled={props.subtitles === null}
          onClick={props.onSubtitles}
          title={props.subtitles === null ? "Subtitles: not for this item" : "Subtitles: source, timing, look"}
          aria-label="Subtitles"
        >
          <Icon name="subtitles" />
        </button>
        <OffsetControl session={s} picture={props.picture} details={details} onDetails={showDetails} />
        <button className="btn icon ghost" onClick={props.onFullscreen} title="Fullscreen (F)" aria-label="Fullscreen">
          <Icon name={document.fullscreenElement ? "exitFullScreen" : "fullScreen"} />
        </button>
      </div>
    </div>
  );
}

type PanelTab = "viewers" | "playlist" | "chat";
interface PanelTabs {
  open: boolean;
  tab: PanelTab;
  viewers: number;
  playlist: number;
  unread: number;
  onTab: (t: PanelTab) => void;
}

/**
 * Viewers, Playlist and Chat as icon tabs in the controls, just left of the right-hand group (a divider between).
 * One opens the side panel on it (leaving fullscreen), another switches it; the panel's ✕ closes it. Counts sit on
 * the icons (unread chat in the accent).
 * Narrow screens hide these and keep the tab row under the video (.rail).
 */
function PanelTabButtons({ open, tab, viewers, playlist, unread, onTab }: PanelTabs) {
  const items = [
    ["viewers", "Viewers", open && tab === "viewers" ? "viewersFilled" : "viewers", viewers, false],
    ["playlist", "Playlist", "playlist", playlist, false],
    ["chat", "Chat", open && tab === "chat" ? "chatFilled" : "chat", unread, true],
  ] as const;
  return (
    <div
      className="tabs panel-tabs"
      role="tablist"
      aria-label="Side panel"
      onKeyDown={(e) => {
        const order = ["viewers", "playlist", "chat"] as const;
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = order[(order.indexOf(tab) + step + order.length) % order.length]!;
        onTab(next);
        (e.currentTarget.querySelector(`[data-tab=${next}]`) as HTMLElement | null)?.focus();
      }}
    >
      {items.map(([key, label, icon, count, alert]) => (
        <button
          key={key}
          data-tab={key}
          role="tab"
          aria-selected={open && tab === key}
          aria-controls="side-panel"
          tabIndex={tab === key ? 0 : -1}
          className={`btn icon ghost panel-tab${open && tab === key ? " on" : ""}`}
          onClick={(e) => {
            onTab(key);
            // A mouse click lets go of focus, so Space plays or pauses again (a focused button keeps Space).
            if (e.detail > 0) e.currentTarget.blur();
          }}
          title={open && tab === key ? label : `${label}: open in the side panel`}
        >
          <Icon name={icon} />
          <span className="sr-only">{label}</span>
          {count > 0 && <span className={alert ? "unread" : "count"}>{count > 99 ? "99+" : count}</span>}
        </button>
      ))}
    </div>
  );
}

const OFFSET_KEY = "kino.offsetMs";
const PANEL_KEY = "kino.panel";

/** The remembered personal offset (ms), clamped to ±2000. */
export function savedOffset(): number {
  const n = Number(load(OFFSET_KEY));
  return Number.isFinite(n) ? Math.max(-2000, Math.min(2000, Math.round(n))) : 0;
}

/** Personal sync offset (C-11.20): local only, never sent; positive plays later (for Bluetooth delay). */
function OffsetControl({
  session: s,
  picture,
  details,
  onDetails,
}: {
  session: ScreenSession;
  picture: PictureProps | null;
  /** The sync readout's drift and speed numbers (C-20.8). */
  details: boolean;
  onDetails: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useLightDismiss(open, "picture", close);
  const [ms, setMs] = useState(s.engine.personalOffsetMs);
  const apply = (v: number) => {
    const clamped = Math.max(-2000, Math.min(2000, Math.round(v)));
    setMs(clamped);
    s.engine.personalOffsetMs = clamped;
    store(OFFSET_KEY, clamped === 0 ? null : String(clamped));
  };
  return (
    <span className="offset" data-pop="picture">
      <button
        className={`btn icon ghost ${ms !== 0 || (picture && !isDefaultView(picture.view)) ? "on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        title="Picture and sound: zoom, aspect, fit and personal sync offset"
        aria-label="Picture and sound"
        aria-expanded={open}
      >
        <Icon name="pictureAndSound" />
        {ms !== 0 ? ` ${ms > 0 ? "+" : ""}${ms}` : ""}
      </button>
      {open && (
        <div className="offset-pop card" role="dialog" aria-label="Picture and sound">
          <h3 className="pop-title">Picture and sound</h3>
          {picture && <PicturePanel picture={picture} />}
          <div className="row">
            <strong className="small">Personal sync offset</strong>
            <span className="spacer" />
            <span className="value small">
              {ms > 0 ? "+" : ""}
              {ms} ms
            </span>
          </div>
          <input
            type="range"
            min={-2000}
            max={2000}
            step={10}
            value={ms}
            onChange={(e) => apply(Number(e.target.value))}
            aria-label="Offset in milliseconds"
          />
          <div className="row">
            <button className="btn small" onClick={() => apply(ms - 50)}>
              −50
            </button>
            <button className="btn small" onClick={() => apply(ms + 50)}>
              +50
            </button>
            <span className="spacer" />
            <button className="btn small ghost" disabled={ms === 0} onClick={() => apply(0)}>
              Reset
            </button>
          </div>
          <p className="muted small">Only for you, never sent. Plus plays later (for example to match Bluetooth headphones).</p>
          <hr />
          <label className="check small">
            <input type="checkbox" checked={details} onChange={(e) => onDetails(e.target.checked)} />
            <span>Show sync details (drift and speed)</span>
          </label>
        </div>
      )}
    </span>
  );
}

/**
 * Others' messages and GIFs over the video, bottom right under the notices (C-18.8; the owner's design, 2026-12-08,
 * moved to the right 2026-12-12, the same on every client). Each bubble: the person's initial in their colour, then
 * their name (in that colour) over the message, or over the GIF; in fullscreen a 2 px outline in their colour and a
 * ring that pulses as it arrives (`--who-ring`: the colour at 45 %). A click opens the chat. The mute icon shows only while the pointer is near the bubbles (`.near`, set
 * by the video box from the pointer's position, so the area around them still takes the video's clicks).
 */
function ChatPops({
  session: s,
  pops,
  onOpen,
  popsRef,
}: {
  session: ScreenSession;
  pops: ChatMessage[];
  onOpen: () => void;
  popsRef: React.RefObject<HTMLDivElement | null>;
}) {
  if (pops.length === 0) return null;
  return (
    <div className="chat-pops" role="log" aria-label="New messages" ref={popsRef}>
      {pops.map((m) => {
        const gif = m.kind === "gif" && m.gif && isGifLink(m.gif.url) ? m.gif : null;
        const color = chatColor(m.from);
        const said = gif ? `${m.name} sent a GIF` : `${m.name}: ${m.kind === "gif" ? "sent a GIF" : m.text}`;
        return (
          <div
            key={m.id}
            className={`chat-pop${gif ? " gif" : ""}`}
            style={{ "--who": color, "--who-ring": withAlpha(color, 0.45) } as React.CSSProperties}
          >
            <button className="chat-pop-body" onClick={onOpen} title="Open the chat" aria-label={`${said}. Open the chat`}>
              <span className="chat-pop-avatar" aria-hidden="true">
                {chatInitial(m.name)}
              </span>
              <span className="chat-pop-main">
                <span className="chat-pop-who">{m.name}</span>
                {gif ? (
                  <img src={gif.url} alt={gif.title ?? "GIF"} referrerPolicy="no-referrer" />
                ) : (
                  <span className="chat-pop-text">{m.kind === "gif" ? "sent a GIF" : m.text}</span>
                )}
              </span>
            </button>
            {m.from && (
              <button
                className="chat-pop-mute"
                onClick={() => s.quiet.set(m.from!, "mute")}
                title={`Mute pop-ups from ${m.name} (their messages stay in the chat)`}
                aria-label={`Mute pop-ups from ${m.name}`}
              >
                <Icon name="mute" size={16} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** How far from the bubbles the pointer counts as "near" them (the mute icons show). */
const POPS_NEAR_PX = 48;

export interface PictureProps {
  view: ViewSettings;
  perFile: boolean;
  change: (v: Partial<ViewSettings>, perFile?: boolean) => void;
  reset: () => void;
}

const ASPECT_NAMES: Record<(typeof ASPECTS)[number], string> = {
  original: "Original",
  "16:9": "16:9",
  "4:3": "4:3",
  "21:9": "21:9",
  "2.35:1": "2.35:1",
  "1:1": "1:1",
};
const FIT_NAMES: Record<(typeof FITS)[number], string> = {
  fit: "Fit",
  fitWidth: "Fit width",
  fitHeight: "Fit height",
  stretch: "Stretch",
  fill: "Fill (crop)",
};

export const isDefaultView = (v: ViewSettings) =>
  v.zoom === DEFAULT_VIEW.zoom && v.aspect === DEFAULT_VIEW.aspect && v.fit === DEFAULT_VIEW.fit && v.panX === 0 && v.panY === 0;

/** Picture settings (C-16.1 to C-16.3, C-16.6): zoom and pan, aspect, fit; remembered as defaults or for this file. */
export function PicturePanel({ picture: p }: { picture: PictureProps }) {
  const v = p.view;
  return (
    <div className="picture-panel">
      <div className="row">
        <strong className="small">Zoom</strong>
        <span className="spacer" />
        <span className="value small">{Math.round(v.zoom * 100)}%</span>
      </div>
      <input
        type="range"
        min={50}
        max={400}
        step={5}
        value={Math.round(v.zoom * 100)}
        onChange={(e) => p.change({ zoom: Number(e.target.value) / 100 })}
        aria-label="Zoom in percent"
      />
      {v.zoom > 1 && (
        <div className="row">
          <label className="small grow">
            Pan left–right
            <input
              type="range"
              min={-100}
              max={100}
              value={Math.round(v.panX * 100)}
              onChange={(e) => p.change({ panX: Number(e.target.value) / 100 })}
            />
          </label>
          <label className="small grow">
            Pan up–down
            <input
              type="range"
              min={-100}
              max={100}
              value={Math.round(v.panY * 100)}
              onChange={(e) => p.change({ panY: Number(e.target.value) / 100 })}
            />
          </label>
        </div>
      )}
      <div className="row">
        <label className="small grow">
          Aspect
          <select
            className="input compact"
            aria-label="Aspect"
            value={v.aspect}
            onChange={(e) => p.change({ aspect: e.target.value as ViewSettings["aspect"] })}
          >
            {ASPECTS.map((a) => (
              <option key={a} value={a}>
                {ASPECT_NAMES[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="small grow">
          Fit
          <select
            className="input compact"
            aria-label="Fit"
            value={v.fit}
            onChange={(e) => p.change({ fit: e.target.value as ViewSettings["fit"] })}
          >
            {FITS.map((f) => (
              <option key={f} value={f}>
                {FIT_NAMES[f]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check small">
        <input type="checkbox" checked={p.perFile} onChange={(e) => p.change({}, e.target.checked)} />
        <span>Remember for this file only</span>
      </label>
      <div className="row">
        <span className="spacer" />
        <button className="btn small ghost" disabled={isDefaultView(v) && !p.perFile} onClick={p.reset}>
          Reset to defaults
        </button>
      </div>
      <p className="muted small">Only on this device. Unless remembered for this file, they are your defaults for every file.</p>
      <hr />
    </div>
  );
}

/**
 * Resume positions (C-13.21): saved every 5 s while this item plays here. Never applied by itself in a screen; someone
 * who may seek is offered "Resume from m:ss" while the item is still near its start.
 */
function useResume(s: ScreenSession, playback: PlaybackSwitch, key: string | null, canSeek: boolean) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [, setClock] = useState(0);
  useEffect(() => {
    if (!key) return;
    const timer = setInterval(() => {
      const item = s.currentItem;
      const pos = playback.position;
      if (!item || s.engine.anchor?.state !== "playing" || s.engine.loadedItemId !== item.id || pos === null) return;
      savePosition(key, pos, playback.mediaDuration ?? item.duration);
    }, SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [s, playback, key]);
  const anchor = s.engine.anchor;
  const at = anchor ? expectedAt(anchor, s.clock.theatreNowMs) : 0;
  const saved = key && canSeek && dismissed !== key && at < MIN_RESUME_S ? resumePosition(key) : null;
  // While offered, look again each second, so the offer goes once the item is past its start.
  useEffect(() => {
    if (saved === null) return;
    const t = setInterval(() => setClock((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [saved]);
  return {
    offer: saved,
    accept: () => {
      if (saved === null) return;
      diag.add("ui", `resume from ${saved.toFixed(1)}`);
      s.seek(saved);
      setDismissed(key);
    },
    dismiss: () => setDismissed(key),
  };
}

/** Sizes and places the <video> in its box from the picture settings, following the box and the video's size. */
export function usePictureBox(boxRef: React.RefObject<HTMLDivElement | null>, video: HTMLVideoElement, view: ViewSettings) {
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const place = () => {
      const r = pictureBox(box.clientWidth, box.clientHeight, video.videoWidth, video.videoHeight, view);
      Object.assign(video.style, {
        position: "absolute",
        objectFit: "fill",
        width: `${r.width}px`,
        height: `${r.height}px`,
        left: `${r.left}px`,
        top: `${r.top}px`,
      });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(box);
    video.addEventListener("resize", place);
    video.addEventListener("loadedmetadata", place);
    return () => {
      ro.disconnect();
      video.removeEventListener("resize", place);
      video.removeEventListener("loadedmetadata", place);
    };
  }, [boxRef, video, view]);
}

/**
 * Keeps the display awake while the screen plays (C-12.11), files, links and YouTube alike; it may sleep while paused.
 * The browser drops the lock when the tab is hidden, so it is asked for again when the tab is visible.
 */
export function useWakeLock(playing: boolean) {
  useEffect(() => {
    type Lock = { release(): Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<Lock> } }).wakeLock;
    if (!wl || !playing) return;
    let lock: Lock | null = null;
    let requesting = false;
    let live = true;
    const acquire = () => {
      if (lock || requesting || document.visibilityState !== "visible") return;
      requesting = true;
      wl.request("screen").then(
        (l) => {
          requesting = false;
          if (live && !lock) lock = l;
          else void l.release();
        },
        () => {
          requesting = false; // refused (power saving, or no permission): the display may sleep
        },
      );
    };
    const onVisibility = () => {
      lock = null; // released by the browser while hidden
      acquire();
    };
    acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisibility);
      if (lock) void lock.release();
    };
  }, [playing]);
}

function zoneText(zone: string, drift: number) {
  switch (zone) {
    case "inSync":
      return "● In sync";
    case "correcting":
      // A small drift is eased back with speed, unnoticed: that is still in sync (the same rule as the status others see).
      return Math.abs(drift) < StatusReporter.catchingDrift ? "● In sync" : "◐ Catching up";
    case "seeking":
      return "↷ Jumping";
    case "buffering":
      return "… Buffering";
    case "host":
      return "● Leading";
    case "paused":
      return "Paused";
    case "starting":
      return "Starting…";
    case "settling":
      return "Settling";
    case "waiting":
      return "Waiting for others";
    case "noFile":
      return "No file";
    default:
      return "";
  }
}

function Playlist({
  session: s,
  controller,
  onAddFiles,
  onAddFolder,
  onAddLink,
  onOpenFile,
  onMatchFiles,
  onMatchFolder,
  onPickFor,
}: {
  session: ScreenSession;
  controller: MediaController;
  onAddFiles: () => void;
  onAddFolder: () => void;
  onAddLink: () => void;
  onOpenFile: () => void;
  onMatchFiles: () => void;
  onMatchFolder: () => void;
  onPickFor: (item: Item) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const canAdd = s.can(Permissions.PlaylistAdd);
  const canAddLink = s.can(Permissions.PlaylistAddExternal);
  const canRemove = s.can(Permissions.PlaylistRemove);
  const canPlay = s.can(Permissions.PlaybackSkip);
  const canReorder = s.can(Permissions.PlaylistReorder);
  return (
    <>
      <div className="row" style={{ marginBottom: 10, flexWrap: "wrap" }}>
        <button className="btn small" disabled={!canAdd} onClick={onAddFiles}>
          ＋ Files
        </button>
        <button className="btn small" disabled={!canAdd} onClick={onAddFolder} title="Adds the folder's videos (not its subfolders)">
          ＋ Folder
        </button>
        <button className="btn small" disabled={!canAddLink} onClick={onAddLink}>
          ＋ Link
        </button>
        <button className="btn small" disabled={!canAdd} onClick={onOpenFile} title="Play one file now, after the current item">
          Open now…
        </button>
        <span className="spacer" />
        {s.can(Permissions.ScreenSettings) && (
          <label className="check small" style={{ margin: 0 }}>
            <input
              type="checkbox"
              checked={s.screen?.autoAdvance ?? true}
              onChange={(e) => s.updateSettings({ autoAdvance: e.target.checked })}
            />
            Auto-advance
          </label>
        )}
      </div>
      <div className="row small" style={{ marginBottom: 10, flexWrap: "wrap", gap: 6 }}>
        <span className="muted">Your copies:</span>
        <button className="btn small ghost" onClick={onMatchFiles} title="Match files on this device to the playlist, without adding them">
          Match my files…
        </button>
        <button className="btn small ghost" onClick={onMatchFolder} title="Match a folder's files to the playlist, without adding them">
          Match a folder…
        </button>
      </div>
      {s.playlist.length === 0 ? (
        <p className="muted small">The playlist is empty.</p>
      ) : (
        <div className="list">
          {s.playlist.map((it, i) => {
            const m = it.kind === "local" ? controller.matchFor(it) : null;
            const current = s.currentItem?.id === it.id;
            return (
              <div
                key={it.id}
                data-kind={it.kind}
                className={`list-item ${current ? "current" : ""}${dragId === it.id ? " dragging" : ""}${dropAt === i && dragId ? " drop-here" : ""}`}
                draggable={canReorder}
                onDragStart={(e) => {
                  e.dataTransfer.setData(PLAYLIST_ROW, it.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragId(it.id);
                }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  setDropAt(i);
                }}
                onDrop={(e) => {
                  const id = e.dataTransfer.getData(PLAYLIST_ROW);
                  if (!id) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (id !== it.id) s.moveItem(id, i);
                  setDragId(null);
                  setDropAt(null);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropAt(null);
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="name" title={it.name}>
                    {current && "▶ "}
                    {it.kind === "youtube" ? "▷ " : it.kind === "url" ? "🔗 " : ""}
                    {it.name}
                  </div>
                  <div className="small muted">
                    {formatTime(it.duration)}
                    {it.kind === "local" &&
                      (m ? (
                        <span className={m.kind === "mismatch" ? "st-mismatch" : "st-sync"}>
                          {" · "}
                          {m.kind === "match"
                            ? "your copy ✓"
                            : m.kind === "likelyMatch"
                              ? `matched: ${m.file.name}`
                              : `length differs: ${m.file.name}`}
                        </span>
                      ) : (
                        <span className="st-nofile"> · no file</span>
                      ))}
                  </div>
                </div>
                <div className="row" style={{ gap: 2 }}>
                  {it.kind === "local" && (
                    <button
                      className="btn small ghost"
                      title={m ? "Use a different file on this device for this item" : "Choose your copy of this file"}
                      onClick={() => onPickFor(it)}
                    >
                      {m ? "Change copy…" : "Choose copy…"}
                    </button>
                  )}
                  {canReorder && i > 0 && (
                    <button className="btn small ghost" title="Move up" onClick={() => s.moveItem(it.id, i - 1)}>
                      ↑
                    </button>
                  )}
                  {canReorder && i < s.playlist.length - 1 && (
                    <button className="btn small ghost" title="Move down" onClick={() => s.moveItem(it.id, i + 1)}>
                      ↓
                    </button>
                  )}
                  {canPlay && !current && (
                    <button className="btn small ghost" title="Play now" onClick={() => s.playItem(it.id)}>
                      ▶
                    </button>
                  )}
                  {canRemove && (
                    <button className="btn small ghost" title="Remove" onClick={() => s.removeItem(it.id)}>
                      ✕
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="muted small" style={{ marginTop: 14 }}>
        Local files are matched to your own copies by length, then name. Only names and lengths are shared.
      </p>
    </>
  );
}

function InviteDialog({ session: s, theatre, onClose }: { session: ScreenSession; theatre: TheatreEntry; onClose: () => void }) {
  const invite = `${DIRECTORY_JOIN}#${theatre.id}/${s.code}`; // opens the app, or the browser
  const browser = `${location.origin}/#${theatre.id}/${s.code}`;
  const isPrivate = s.screen?.visibility === "private";
  const sentence = `Join my screen on Kino: ${invite} (code ${s.code})${isPrivate ? ", ask me for the password" : ""}`;
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const copy = (key: string, text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => setCopied(key),
      () => setCopied(null),
    );
  const copyButton = (key: string, text: string, label = "Copy") => (
    <button type="button" className="btn" onClick={() => copy(key, text)}>
      {copied === key ? "Copied" : label}
    </button>
  );
  return (
    <Dialog title="Invite people" onClose={onClose}>
      <p className="muted small">Screen code</p>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="mono" style={{ fontSize: "2rem", letterSpacing: "0.14em" }}>
          {s.code}
        </span>
        <span className="spacer" />
        {copyButton("code", s.code, "Copy code")}
      </div>
      <label className="field">
        Invite link (opens the Kino app, or the browser)
        <div className="row">
          <input className="input" readOnly value={invite} onFocus={(e) => e.target.select()} />
          {copyButton("invite", invite)}
        </div>
      </label>
      <label className="field">
        Browser-only link
        <div className="row">
          <input className="input" readOnly value={browser} onFocus={(e) => e.target.select()} />
          {copyButton("browser", browser)}
        </div>
      </label>
      <label className="field">
        Message to share
        <div className="row">
          <input className="input" readOnly value={sentence} onFocus={(e) => e.target.select()} />
          {copyButton("sentence", sentence)}
        </div>
      </label>
      {isPrivate && <p className="muted small">This screen is private: people also need its password.</p>}
      <div className="actions">
        {s.canInvite &&
          (confirmNew ? (
            <>
              <span className="small">Make a new code? The old code and links stop working.</span>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  s.regenerateCode();
                  setConfirmNew(false);
                  setCopied(null);
                }}
              >
                New code
              </button>
              <button type="button" className="btn" onClick={() => setConfirmNew(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirmNew(true)}>
              New code…
            </button>
          ))}
        <span className="spacer" />
        <button className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

function LinkDialog({
  canExternal,
  onAdd,
  onClose,
}: {
  canExternal: boolean;
  onAdd: (item: { kind: "url" | "youtube"; name: string; duration: null; url: string }, openNow: boolean) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const yt = youTubeId(url);
  const direct = /^https?:\/\/\S+$/i.test(url.trim());
  const ok = canExternal && (yt !== null || direct);
  const submit = (now: boolean) => {
    if (!ok) return;
    if (yt) onAdd({ kind: "youtube", name: `YouTube video ${yt}`, duration: null, url: youTubeWatchUrl(yt) }, now);
    else {
      const u = new URL(url.trim()).toString();
      onAdd({ kind: "url", name: linkFallbackName(u), duration: null, url: u }, now); // named from its server on the way
    }
  };
  return (
    <Dialog title="Add a link" onClose={onClose}>
      <p className="muted small">A direct video link (MP4, WebM…) or a YouTube video. Everyone streams it from the source.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(false); // Enter adds; "Open now" is only ever a click
        }}
      >
        <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        {!canExternal && <p className="error-text small">You don't have permission to add links in this screen.</p>}
        {yt && (
          <p className="muted small">It plays in YouTube's own player, so YouTube's rules apply (some owners don't allow other sites).</p>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={!ok} onClick={() => submit(true)} title="Play it now, after the current item">
            Open now
          </button>
          <button type="submit" className="btn primary" disabled={!ok}>
            Add
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const NO_CHAPTERS: Chapter[] = [];

/** The seek preview's text: the time, and the chapter's title when it falls in a titled one (as on Windows). */
export function previewText(t: number, chapters: readonly Chapter[]): string {
  const title = chapterAt(chapters, t);
  return title ? `${clockTime(t)} · ${title}` : clockTime(t);
}

/** A 2 px mark per chapter over the seek bar, where the thumb would be at its start (C-12.12). */
export function ChapterMarks({ chapters, duration, width }: { chapters: readonly Chapter[]; duration: number | null; width: number }) {
  const marks = chapterMarks(chapters, duration);
  if (!marks.length || !duration || width === 0) return null;
  return (
    <span className="chapter-marks" aria-hidden="true">
      {marks.map((c) => (
        <span key={c.time} className="chapter-mark" style={{ left: seekXAt(c.time, width, duration) - 1 }} />
      ))}
    </span>
  );
}

/** Drag type of a playlist row being reordered (so a row dropped on the stage isn't taken for files). */
const PLAYLIST_ROW = "application/x-kino-item";

/** Dropped files, and the top-level media of dropped folders (C-13.2, WEB-13.P1). */
export async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory)) return [...dt.files];
  const out: File[] = [];
  for (const entry of entries) {
    if (entry.isFile) out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
    else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const children: FileSystemEntry[] = [];
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (batch.length === 0) break;
        children.push(...batch);
      }
      const files = await Promise.all(
        children.filter((c) => c.isFile).map((c) => new Promise<File>((res, rej) => (c as FileSystemFileEntry).file(res, rej))),
      );
      out.push(...topLevelMedia(files.map((f) => ({ name: f.name, path: f.name, file: f }))).map((x) => x.file));
    }
  }
  return out;
}

/** A YouTube video's title from oEmbed (no API key), or the fallback (C-14.9). */
async function youTubeTitle(watchUrl: string, fallback: string): Promise<string> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return fallback;
    const title = ((await res.json()) as { title?: unknown }).title;
    return typeof title === "string" && title.trim() ? title.trim().slice(0, 200) : fallback;
  } catch {
    return fallback;
  }
}
