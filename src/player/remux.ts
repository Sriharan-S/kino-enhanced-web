// Plays a Matroska file through Media Source Extensions (C-15.4): core/mkv.ts reads clusters, core/fmp4.ts rewraps
// them as fragmented MP4, and this feeds the SourceBuffers about 30 s ahead of the playhead, reading from the nearest
// cue on a seek outside what is buffered, and dropping what is long past (the browser's buffer is limited).
import { diag } from "../core/diag";
import { Fragmenter, initSegment } from "../core/fmp4";
import { cueBefore, type MkvHeader, readCluster } from "../core/mkv";
import { type FileInspection, type ReadAt, readerFor } from "../core/formats";
import type { RemuxPlan } from "../core/remux";

/** Seconds kept buffered ahead of the playhead, and behind it. */
const AHEAD_S = 30;
const BEHIND_S = 20;

type MediaSourceLike = MediaSource;

/** MediaSource, or Safari's ManagedMediaSource (iPhone), or null without MSE. */
export function mediaSourceClass(): (new () => MediaSourceLike) | null {
  const g = globalThis as { ManagedMediaSource?: new () => MediaSourceLike; MediaSource?: new () => MediaSourceLike };
  return g.ManagedMediaSource ?? g.MediaSource ?? null;
}

interface Lane {
  sb: SourceBuffer;
  frag: Fragmenter;
  track: number;
}

export class MkvRemux {
  /** The object URL to give the <video>. */
  readonly url: string;
  private ms: MediaSourceLike;
  private lanes: Lane[] = [];
  private readAt: number | null;
  private generation = 0;
  private pumping = false;
  private ended = false;
  private disposed = false;
  private wake: (() => void) | null = null;

  constructor(
    private readonly read: ReadAt,
    private readonly header: MkvHeader,
    private readonly plan: RemuxPlan,
    private readonly video: HTMLVideoElement,
  ) {
    const Ms = mediaSourceClass();
    if (!Ms) throw new Error("no Media Source Extensions");
    this.ms = new Ms();
    this.readAt = header.firstCluster;
    // ManagedMediaSource plays only with remote playback off (or an AirPlay alternative).
    if ("ManagedMediaSource" in globalThis) video.disableRemotePlayback = true;
    this.url = URL.createObjectURL(this.ms);
    video.dataset.remux = "mp4"; // for the diagnostics and the browser test: this <video> plays a rewrapped file
    this.ms.addEventListener("sourceopen", this.onOpen, { once: true });
    video.addEventListener("seeking", this.onSeeking);
    video.addEventListener("timeupdate", this.poke);
    video.addEventListener("waiting", this.poke);
  }

  private onOpen = () => {
    if (this.disposed) return;
    try {
      if (this.header.duration) this.ms.duration = this.header.duration;
      for (const part of [this.plan.video, this.plan.audio]) {
        if (!part) continue;
        const sb = this.ms.addSourceBuffer(part.mp4.mime);
        const frameNs = part.track.defaultDuration;
        this.lanes.push({ sb, frag: new Fragmenter(part.mp4, frameNs), track: part.track.number });
      }
      diag.add("media", `remux: ${this.lanes.map((l) => l.frag.track.mime).join(" + ")}`);
      void this.start();
    } catch (e) {
      this.fail(e);
    }
  };

  private async start() {
    for (const l of this.lanes) await this.append(l.sb, initSegment(l.frag.track));
    void this.pump();
  }

  private fail(e: unknown) {
    diag.add("media", `remux failed: ${e instanceof Error ? e.message : String(e)}`);
    if (this.ms.readyState === "open")
      try {
        this.ms.endOfStream("decode");
      } catch {
        // already closing
      }
  }

  private poke = () => {
    const w = this.wake;
    this.wake = null;
    w?.();
  };

  /** A seek outside what is buffered: read again from the cue before it. */
  private onSeeking = () => {
    const t = this.video.currentTime;
    if (this.lanes.length && this.lanes.every((l) => inRange(l.sb.buffered, t))) return this.poke();
    const from = cueBefore(this.header, t);
    diag.add("media", `remux: seek to ${t.toFixed(2)} → read from ${from}`);
    this.generation++;
    this.readAt = from;
    this.ended = false;
    for (const l of this.lanes) l.frag.reset();
    this.poke();
    void this.pump();
  };

  /** Seconds buffered ahead of the playhead in every lane (0 when it isn't buffered). */
  private ahead(): number {
    const t = this.video.currentTime;
    let min = Infinity;
    for (const l of this.lanes) {
      const r = l.sb.buffered;
      let end = 0;
      for (let i = 0; i < r.length; i++) if (r.start(i) <= t + 0.5 && r.end(i) >= t) end = Math.max(end, r.end(i));
      min = Math.min(min, end ? end - t : 0);
    }
    return min === Infinity ? 0 : min;
  }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.disposed) {
        if (this.readAt === null || this.readAt >= this.header.segmentEnd) {
          await this.finish();
          await new Promise<void>((r) => (this.wake = r));
          continue;
        }
        if (this.ahead() > AHEAD_S) {
          await new Promise<void>((r) => {
            this.wake = r;
            setTimeout(r, 1000);
          });
          continue;
        }
        const gen = this.generation;
        const cluster = await readCluster(this.read, this.header, this.readAt, new Set(this.lanes.map((l) => l.track)));
        if (this.disposed) return;
        if (gen !== this.generation) continue; // a seek moved the reading
        this.readAt = cluster ? cluster.next : null;
        if (!cluster) continue;
        for (const l of this.lanes) {
          const frames = cluster.frames.filter((f) => f.track === l.track);
          for (const seg of l.frag.push(frames)) {
            await this.append(l.sb, seg);
            if (gen !== this.generation || this.disposed) break;
          }
          await this.trim(l.sb);
        }
      }
    } catch (e) {
      if (!this.disposed) this.fail(e);
    } finally {
      this.pumping = false;
    }
  }

  /** The end of the file: what the video fragmenter holds, then end of stream (once per reading). */
  private async finish() {
    if (this.ended) return;
    this.ended = true;
    for (const l of this.lanes) for (const seg of l.frag.flush()) await this.append(l.sb, seg);
    if (this.ms.readyState === "open" && this.lanes.every((l) => !l.sb.updating))
      try {
        this.ms.endOfStream();
      } catch {
        // a seek reopened it meanwhile
      }
  }

  /** Appends once the buffer is free; when the browser's buffer is full, drops what is long past and tries again. */
  private async append(sb: SourceBuffer, data: Uint8Array) {
    for (let attempt = 0; ; attempt++) {
      await idle(sb);
      if (this.disposed) return;
      try {
        sb.appendBuffer(data as BufferSource);
        await idle(sb);
        return;
      } catch (e) {
        if (!(e instanceof DOMException) || e.name !== "QuotaExceededError" || attempt > 30) throw e;
        if (!(await this.trim(sb, true))) await new Promise((r) => setTimeout(r, 1000)); // full of what's next: wait
      }
    }
  }

  /**
   * Drops what is more than 20 s behind the playhead (once over a minute of it has built up, or when `full`), and
   * when `full`, what lies well beyond the part being read (left there by an earlier seek). Whether it dropped any.
   */
  private async trim(sb: SourceBuffer, full = false): Promise<boolean> {
    const t = this.video.currentTime;
    const r = sb.buffered;
    if (!r.length) return false;
    const behind = t - BEHIND_S;
    if (r.start(0) < behind - (full ? 0 : 60)) {
      await idle(sb);
      sb.remove(0, behind);
      await idle(sb);
      return true;
    }
    const far = t + AHEAD_S * 2;
    if (full && r.end(r.length - 1) > far) {
      await idle(sb);
      const d = this.ms.duration;
      sb.remove(far, Number.isFinite(d) && d > far ? d : Infinity);
      await idle(sb);
      return true;
    }
    return false;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.poke();
    this.video.removeEventListener("seeking", this.onSeeking);
    this.video.removeEventListener("timeupdate", this.poke);
    this.video.removeEventListener("waiting", this.poke);
    delete this.video.dataset.remux;
    URL.revokeObjectURL(this.url);
  }
}

function inRange(r: TimeRanges, t: number) {
  for (let i = 0; i < r.length; i++) if (r.start(i) <= t && t < r.end(i)) return true;
  return false;
}

const idle = (sb: SourceBuffer) =>
  sb.updating ? new Promise<void>((r) => sb.addEventListener("updateend", () => r(), { once: true })) : Promise.resolve();

/** The test switch: `localStorage["kino.remux"] = "always"` rewraps every Matroska file Kino can (the browser test). */
export const forceRemux = () => {
  try {
    return localStorage.getItem("kino.remux") === "always";
  } catch {
    return false;
  }
};

/** A local file for the <video>: its blob URL, or a MediaSource that rewraps it (C-15.4). */
export interface LocalFeed {
  url: string;
  remuxed: boolean;
  dispose(): void;
}

export function openLocal(file: File, video: HTMLVideoElement, inspection: FileInspection | null | undefined): LocalFeed {
  video.removeAttribute("crossorigin"); // a link before may have set it (links.ts)
  if (inspection?.plan && inspection.header) {
    try {
      const r = new MkvRemux(readerFor(file), inspection.header, inspection.plan, video);
      return { url: r.url, remuxed: true, dispose: () => r.dispose() };
    } catch (e) {
      diag.add("media", `remux unavailable: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const url = URL.createObjectURL(file);
  return { url, remuxed: false, dispose: () => URL.revokeObjectURL(url) };
}
