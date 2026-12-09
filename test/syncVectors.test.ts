// The shared sync test vectors (C-11.22): every file in the main repo's protocol/sync-vectors, replayed against this
// engine, every step's outputs compared (format and rules: protocol/sync-vectors/README.md). Found like the contract
// tests' examples: KINO_PROTOCOL_DIR, else a sibling checkout (../kino or ../kino-enhanced). Required in CI.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type Anchor, expectedAt } from "../src/core/protocol";
import {
  ClockSync,
  DEFAULT_SETTINGS,
  type Playback,
  rttJumped,
  StatusReporter,
  SyncEngine,
  type SyncSettings,
  type SyncZone,
  YOUTUBE_SETTINGS,
} from "../src/core/sync";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface PlayerJson {
  position: number | null | "NaN";
  duration: number | null;
  paused: boolean;
  buffering: boolean;
}
interface EngineFields {
  enabled?: boolean;
  requireLoadedItem?: boolean;
  loadedItemId?: string | null;
  personalOffsetMs?: number;
  settings?: "default" | "youtube";
  overrides?: Partial<SyncSettings>;
}
interface Step {
  do: string;
  expect?: Json;
  [k: string]: unknown;
}
interface Vector {
  id: string;
  kind: "engine" | "clock" | "status" | "anchor";
  tolerance: number;
  settings?: "default" | "youtube";
  overrides?: Partial<SyncSettings>;
  engine?: EngineFields;
  player?: PlayerJson;
  steps: Step[];
}

function vectorsDir(): string | null {
  const env = process.env.KINO_PROTOCOL_DIR;
  const roots = env ? [env] : ["kino", "kino-enhanced"].map((n) => resolve(__dirname, "..", "..", n, "protocol"));
  for (const p of roots) if (existsSync(join(p, "sync-vectors"))) return join(p, "sync-vectors");
  return null;
}

const dir = vectorsDir();
const required = !!process.env.CI || !!process.env.KINO_PROTOCOL_DIR;
const vectors: Vector[] = dir
  ? ["engine", "clock", "status", "anchor"].flatMap((kind) =>
      existsSync(join(dir, kind))
        ? readdirSync(join(dir, kind))
            .filter((f) => f.endsWith(".json"))
            .map((f) => JSON.parse(readFileSync(join(dir, kind, f), "utf8")) as Vector)
        : [],
    )
  : [];

/** null when `actual` matches `expected` (numbers within tol; NaN is null), else what differs. */
function differs(actual: unknown, expected: Json | undefined, tol: number, path = ""): string | null {
  if (typeof expected === "number")
    return typeof actual === "number" && Math.abs(actual - expected) <= tol ? null : `${path}: expected ${expected}, got ${String(actual)}`;
  if (expected === null)
    return actual === null || actual === undefined || (typeof actual === "number" && Number.isNaN(actual))
      ? null
      : `${path}: expected null, got ${JSON.stringify(actual)}`;
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length)
      return `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
    for (let i = 0; i < expected.length; i++) {
      const d = differs(actual[i], expected[i], tol, `${path}[${i}]`);
      if (d) return `${d} (in ${JSON.stringify(actual)})`;
    }
    return null;
  }
  if (typeof expected === "object" && expected !== undefined) {
    if (typeof actual !== "object" || actual === null) return `${path}: expected an object, got ${JSON.stringify(actual)}`;
    const a = actual as Record<string, unknown>;
    const keys = new Set([...Object.keys(expected), ...Object.keys(a)]);
    for (const k of keys) {
      if (!(k in expected)) return `${path}.${k}: unexpected (${JSON.stringify(a[k])})`;
      const d = differs(a[k], expected[k], tol, `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return actual === expected ? null : `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
}

const num = (v: number | null | "NaN"): number | null => (v === "NaN" ? NaN : v);

class FakePlayer implements Playback {
  position: number | null;
  mediaDuration: number | null;
  isPaused: boolean;
  isBuffering: boolean;
  commands: Record<string, number | boolean>[] = [];
  constructor(p: PlayerJson) {
    this.position = num(p.position);
    this.mediaDuration = p.duration;
    this.isPaused = p.paused;
    this.isBuffering = p.buffering;
  }
  apply(p: Partial<PlayerJson> | undefined) {
    if (!p) return;
    if (p.position !== undefined) this.position = num(p.position);
    if (p.duration !== undefined) this.mediaDuration = p.duration;
    if (p.paused !== undefined) this.isPaused = p.paused;
    if (p.buffering !== undefined) this.isBuffering = p.buffering;
  }
  setPaused(paused: boolean) {
    this.commands.push({ setPaused: paused });
    this.isPaused = paused;
  }
  seek(seconds: number) {
    this.commands.push({ seek: seconds });
    this.position = seconds;
  }
  setSpeed(speed: number) {
    this.commands.push({ setSpeed: speed });
  }
}

function settingsFor(name: string | undefined, overrides: Partial<SyncSettings> | undefined): SyncSettings {
  const base = name === "youtube" ? YOUTUBE_SETTINGS : name === "default" ? DEFAULT_SETTINGS : null;
  if (!base) throw new Error(`unknown settings ${name}`);
  if (!overrides) return base;
  for (const k of Object.keys(overrides)) if (!(k in base)) throw new Error(`unknown setting ${k}`);
  return { ...base, ...overrides };
}

function applySet(engine: SyncEngine, set: EngineFields) {
  for (const k of Object.keys(set)) {
    if (k === "settings") engine.settings = settingsFor(set.settings, set.overrides);
    else if (k === "enabled") engine.enabled = set.enabled!;
    else if (k === "requireLoadedItem") engine.requireLoadedItem = set.requireLoadedItem!;
    else if (k === "loadedItemId") engine.loadedItemId = set.loadedItemId ?? null;
    else if (k === "personalOffsetMs") engine.personalOffsetMs = set.personalOffsetMs!;
    else if (k !== "overrides") throw new Error(`unknown engine field ${k}`);
  }
}

/** Each step's outputs, in the vector's shape (undefined: the step has none). */
function run(v: Vector): unknown[] {
  switch (v.kind) {
    case "engine": {
      const player = new FakePlayer(v.player!);
      let t = 0,
        theatre = 0;
      const pending: (() => void)[] = [];
      const engine = new SyncEngine(
        player,
        () => theatre,
        () => t,
        settingsFor(v.settings, v.overrides),
        (delayMs, action) => {
          player.commands.push({ schedule: delayMs });
          pending.push(action);
        },
      );
      applySet(engine, v.engine ?? {});
      return v.steps.map((s) => {
        t = s.t as number;
        theatre = s.theatre as number;
        player.apply(s.player as Partial<PlayerJson> | undefined);
        player.commands = [];
        if (s.do === "anchor") engine.applyAnchor(s.anchor as Anchor);
        else if (s.do === "tick") engine.tick(s.dt as number);
        else if (s.do === "set") applySet(engine, s.set as EngineFields);
        else if (s.do === "fire") for (const a of pending.splice(0)) a();
        else throw new Error(`unknown step ${s.do}`);
        const { zone, drift, rate, seekLatency } = engine.status;
        return s.do === "fire" ? { commands: player.commands } : { zone, drift, rate, seekLatency, commands: player.commands };
      });
    }
    case "clock": {
      const clock = new ClockSync(() => 0);
      return v.steps.map((s) => {
        const n = (k: string) => s[k] as number;
        switch (s.do) {
          case "sample":
            return void clock.addSample(n("t0"), n("ts"), n("t1"));
          case "commit": {
            const ok = clock.commit();
            return { ok, offset: clock.offset, rttMs: clock.rttMs, isSynced: clock.isSynced };
          }
          case "pending":
            return { pendingRttMs: clock.pendingRttMs };
          case "discard":
            return void clock.discardSamples();
          case "rttJumped":
            return rttJumped(n("round"), (s.committed as number | null) ?? NaN);
          default:
            throw new Error(`unknown clock step ${s.do}`);
        }
      });
    }
    case "status": {
      const r = new StatusReporter();
      return v.steps.map((s) =>
        "drift" in s
          ? r.update(s.zone as SyncZone, s.mismatch as boolean, s.now as number, s.drift as number)
          : r.update(s.zone as SyncZone, s.mismatch as boolean, s.now as number),
      );
    }
    case "anchor":
      // Clients run expectedAt only; the other steps are the theatre's (protocol/sync-vectors/theatre.mjs).
      return v.steps.map((s) => (s.do === "expectedAt" ? expectedAt(s.anchor as Anchor, s.now as number) : undefined));
  }
}

describe.skipIf(!dir && !required)("shared sync vectors (protocol/sync-vectors in the main repo)", () => {
  it("finds the vectors", () => {
    expect(dir, "protocol/sync-vectors wasn't found (KINO_PROTOCOL_DIR or a sibling kino checkout)").not.toBeNull();
    expect(vectors.length).toBeGreaterThan(0);
  });

  it.each(vectors.map((v) => [v.id, v] as const))("%s", (_id, v) => {
    expect(v.tolerance).toBeGreaterThan(0);
    const out = run(v);
    v.steps.forEach((s, i) => {
      if (v.kind === "anchor" && s.do !== "expectedAt") return;
      const d = differs(out[i], s.expect, v.tolerance);
      expect(d, `step ${i} (${s.do}${s.t !== undefined ? ` at t=${String(s.t)}` : ""})`).toBeNull();
    });
  });
});
