// Cross-platform sync test (C-21.7.2, C-21.7.10): Windows and the web in one screen, on this PC.
// Both scenarios use the same generated file and a live theatre, and compare every client's position with the host's
// at the same instant (all clients log against this PC's clock: the web with performance.timeOrigin + now(), Windows
// in its --synclog unix_ms column).
//   A: a web host (scripted: play, seek, pause, play) with a Windows viewer (knocked 1.5 s off once) and a web viewer.
//   B: a Windows host (autoplay, one scripted seek) with two web viewers.
// Pass/fail per C-21.7.2: after play, seek and pause, every viewer is within 100 ms within 10 s; a 1.5 s knock is
// recovered within 45 s.
//   node scripts/cross-sync.mjs [appUrl] [theatreUrl] [workDir]
// Env: KINO_WINDOWS_EXE (default: the Release x64 build in ../kino-enhanced-windows), KINO_BROWSER=chrome|msedge.
// Opens one Kino for Windows window at a time (separate test profiles); browsers are headless.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const app = process.argv[2] ?? "https://kino-web.srie.workers.dev";
const theatre = process.argv[3] ?? "https://kino-aurora.srie.workers.dev";
const work = resolve(process.argv[4] ?? join(process.env.TEMP ?? process.env.TMPDIR ?? ".", "kino-cross-sync"));
const exe =
  process.env.KINO_WINDOWS_EXE ??
  resolve("../kino-enhanced-windows/src/Kino.App/bin/x64/Release/net10.0-windows10.0.19041.0/win-x64/Kino.exe");
const channel = process.env.KINO_BROWSER === "chrome" ? "chrome" : "msedge";
const muxer = readFileSync(new URL("../node_modules/webm-muxer/build/webm-muxer.js", import.meta.url), "utf8");
const SECONDS = 240;
const FILE = "Cross Sync Test.webm";

if (!existsSync(exe)) throw new Error(`Kino for Windows not found at ${exe} (build it, or set KINO_WINDOWS_EXE)`);
mkdirSync(work, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.timeOrigin + performance.now();
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

// ---- Clients ------------------------------------------------------------------------------------------------------

const browser = await chromium.launch({ channel, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const pages = [];
async function webClient(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, bypassCSP: true });
  await ctx.addInitScript((n) => {
    try {
      localStorage.setItem("kino.name", n);
      localStorage.setItem("kino.volume", "0");
    } catch {
      /* not our frame */
    }
  }, name);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] page error: ${e.message}`));
  pages.push(page);
  return page;
}

/** Starts recording { t: unix ms, pos, paused } every 50 ms in the page. */
const record = (page) =>
  page.evaluate(() => {
    window.__samples = [];
    setInterval(() => {
      const v = document.querySelector("video");
      if (v && v.readyState >= 1)
        window.__samples.push({ t: performance.timeOrigin + performance.now(), pos: v.currentTime, paused: v.paused });
    }, 50);
  });
const samplesOf = (page) => page.evaluate(() => window.__samples);

function windowsClient(args, log) {
  const child = spawn(exe, [...args, "--synclog", log, "--volume", "0", "--window", "40,40,960,600"], { stdio: "ignore" });
  child.on("error", (e) => console.log(`Kino for Windows: ${e.message}`));
  return child;
}
/** Rows of a --synclog; rows.events holds its "# …" lines, timed by the row after each. */
function windowsSamples(log) {
  const rows = [];
  rows.events = [];
  let pending = [];
  for (const line of readFileSync(log, "utf8").split(/\r?\n/).slice(1)) {
    if (!line) continue;
    if (line.startsWith("#")) {
      pending.push(line.slice(1).trim());
      continue;
    }
    const c = line.split(",");
    const t = Number(c[6]);
    const pos = Number(c[1]);
    if (Number.isFinite(t) && Number.isFinite(pos)) {
      rows.push({ t, pos, zone: c[4] });
      for (const text of pending) rows.events.push({ text, t });
      pending = [];
    }
  }
  return rows;
}

async function makeVideo(page) {
  await page.addScriptTag({ content: muxer });
  const b64 = await page.evaluate(async (seconds) => {
    const W = 320,
      H = 180,
      FPS = 25;
    const { Muxer, ArrayBufferTarget } = window.WebMMuxer;
    const target = new ArrayBufferTarget();
    const mux = new Muxer({ target, video: { codec: "V_VP8", width: W, height: H, frameRate: FPS } });
    const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (e) => console.error(e) });
    enc.configure({ codec: "vp8", width: W, height: H, bitrate: 150_000, framerate: FPS });
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d");
    for (let i = 0; i < FPS * seconds; i++) {
      g.fillStyle = `hsl(${(i * 3) % 360} 60% 30%)`;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      g.font = "bold 48px monospace";
      g.fillText((i / FPS).toFixed(2), 40, 110);
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(f, { keyFrame: i % FPS === 0 });
      f.close();
      if (enc.encodeQueueSize > 30) await new Promise((r) => setTimeout(r, 0));
    }
    await enc.flush();
    mux.finalize();
    const bytes = new Uint8Array(target.buffer);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, SECONDS);
  return Buffer.from(b64, "base64");
}

async function chooseCopy(page, video) {
  await page.getByText("Choose your copy").waitFor({ timeout: 30_000 });
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose file…" }).click()]);
  await fc.setFiles({ name: FILE, mimeType: "video/webm", buffer: video });
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 30_000 });
}

// ---- Analysis -----------------------------------------------------------------------------------------------------

/** The host's position at time t, interpolated; null across a jump (seek) or a gap in the log. */
function hostAt(host, t) {
  let lo = 0,
    hi = host.length - 1;
  if (!host.length || t < host[0].t || t > host[hi].t) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (host[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = host[lo],
    b = host[hi];
  const dt = b.t - a.t;
  if (dt > 1000) return null;
  const dp = b.pos - a.pos;
  if (Math.abs(dp - dt / 1000) > 0.2 && Math.abs(dp) > 0.05) return null; // a seek between the two samples
  return dt === 0 ? a.pos : a.pos + (dp * (t - a.t)) / dt;
}
function gaps(host, viewer) {
  const out = [];
  for (const s of viewer) {
    const h = hostAt(host, s.t);
    if (h !== null) out.push({ t: s.t, gap: s.pos - h });
  }
  return out;
}
/** After an action at `at`: when the gap first stays under `limit` for 2 s, and the worst gap later in [from, to]. */
function settle(g, at, until, limit = 0.1) {
  const span = g.filter((x) => x.t >= at && x.t < until);
  let inSince = null,
    settledAt = null;
  for (const x of span) {
    if (Math.abs(x.gap) < limit) {
      inSince ??= x.t;
      if (x.t - inSince >= 2000) {
        settledAt = inSince;
        break;
      }
    } else inSince = null;
  }
  const after = span.filter((x) => settledAt !== null && x.t >= settledAt);
  const worst = after.reduce((m, x) => Math.max(m, Math.abs(x.gap)), 0);
  return { settleMs: settledAt === null ? null : settledAt - at, worstMs: worst * 1000, n: span.length };
}
function report(label, g, marks, end, settleLimitMs) {
  const bounds = [...marks.map((m) => m.at), end];
  marks.forEach((m, i) => {
    const r = settle(g, m.at, bounds[i + 1]);
    const ok = r.settleMs !== null && r.settleMs <= settleLimitMs(m);
    check(
      ok,
      `${label} after ${m.what}: within 100 ms after ${r.settleMs === null ? "never" : `${(r.settleMs / 1000).toFixed(1)} s`}, then worst ${r.worstMs.toFixed(0)} ms (${r.n} samples)`,
    );
  });
}
const pausedGap = (a, b) => Math.abs(a - b) * 1000;

// ---- Scenario A: web host, Windows viewer, web viewer -------------------------------------------------------------

const q = `?theatre=${encodeURIComponent(theatre)}`;
let kino = null;
try {
  const host = await webClient("Web host");
  await host.goto(`${app}/${q}`);
  const video = await makeVideo(host);
  const file = join(work, FILE);
  writeFileSync(file, video);
  check(video.length > 10_000, `generated a ${SECONDS} s test video (${(video.length / 1024).toFixed(0)} KB)`);

  console.log("\nScenario A: web host, Windows viewer, web viewer");
  await host.getByRole("button", { name: /Create a screen/ }).click();
  await host.getByPlaceholder("Movie night").fill("Cross sync A");
  await host.locator(".dialog .actions .primary").click();
  await host.locator(".topbar").waitFor({ timeout: 30_000 });
  const code = (await host.locator(".topbar .screen-name").getAttribute("data-code")).trim();
  const [chooser] = await Promise.all([host.waitForEvent("filechooser"), host.getByRole("button", { name: "Open files…" }).click()]);
  await chooser.setFiles({ name: FILE, mimeType: "video/webm", buffer: video });
  await host.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 30_000 });
  const dismiss = host.locator(".resume-offer").getByRole("button", { name: "Dismiss" });
  if (await dismiss.count()) await dismiss.click();
  check(true, `web host created ${code} and opened the file`);

  const viewer = await webClient("Web viewer");
  await viewer.goto(`${app}/${q}#local/${code}`);
  await chooseCopy(viewer, video);
  const winLogA = join(work, "windows-viewer.csv");
  kino = windowsClient(
    [
      file,
      "--profile",
      "cross-viewer",
      "--name",
      "Windows viewer",
      "--theatre",
      theatre,
      "--join",
      code,
      "--perturb",
      "1.5",
      "--perturb-after",
      "45",
    ],
    winLogA,
  );
  // The Windows viewer has joined when the host lists three people.
  await host.waitForFunction(() => document.body.innerText.includes("Windows viewer"), null, { timeout: 60_000 });
  check(true, "Windows viewer joined");
  await sleep(4000); // let it load and settle its clock
  await Promise.all([record(host), record(viewer)]);

  const marks = [];
  const act = async (what, fn) => {
    marks.push({ what, at: now() });
    await fn();
  };
  await act("play", () => host.locator("body").press(" "));
  await sleep(15_000);
  await act("seek +60 s", async () => {
    for (let i = 0; i < 12; i++) await host.locator("body").press("ArrowRight");
  });
  await sleep(15_000);
  await act("pause", () => host.locator("body").press(" "));
  await sleep(4000);
  const pausedAt = now();
  const [hp, vp] = await Promise.all([host, viewer].map((p) => p.evaluate(() => document.querySelector("video").currentTime)));
  await act("play again", () => host.locator("body").press(" "));
  await sleep(75_000); // includes the Windows viewer's 1.5 s knock (45 s after it first reports in sync) and its recovery
  const end = now();

  const hostSamples = (await samplesOf(host)).filter((s) => !s.paused);
  const webGaps = gaps(
    hostSamples,
    (await samplesOf(viewer)).filter((s) => !s.paused),
  );
  const winRows = windowsSamples(winLogA);
  const winGaps = gaps(hostSamples, winRows);
  const playMarks = marks.filter((m) => m.what !== "pause");
  report("web viewer", webGaps, playMarks, end, () => 10_000);
  const knock = winRows.events.find((e) => e.text.startsWith("perturbed"));
  check(Boolean(knock), "the Windows viewer was knocked 1.5 s off once");
  // Before the knock: the usual checks. The knock is judged as the spec puts it, by the engine itself: back in its
  // InSync zone within 45 s, by rate alone (no Seeking). The gap to the host is shown too, for information: it
  // includes the host's own few tens of ms, so it crosses 100 ms about a second later.
  report("Windows viewer", knock ? winGaps.filter((x) => x.t < knock.t) : winGaps, playMarks, knock?.t ?? end, () => 10_000);
  if (knock) {
    const afterKnock = winRows.filter((r) => r.t >= knock.t);
    const left = afterKnock.findIndex((r) => r.zone !== "InSync"); // the engine notices the knock a tick or two later
    const back = left < 0 ? undefined : afterKnock.slice(left).find((r) => r.zone === "InSync");
    const jumped = afterKnock.some((r) => back && r.t < back.t && r.zone === "Seeking");
    const backS = back ? (back.t - knock.t) / 1000 : null;
    check(
      backS !== null && backS <= 45 && !jumped,
      `Windows viewer after the 1.5 s knock: back in sync after ${backS === null ? "never" : `${backS.toFixed(1)} s`}${jumped ? ", with a jump" : ", by rate alone"}`,
    );
    const r = settle(winGaps, knock.t, end);
    console.log(
      `     (gap to the host: within 100 ms after ${r.settleMs === null ? "never" : `${(r.settleMs / 1000).toFixed(1)} s`}, then worst ${r.worstMs.toFixed(0)} ms)`,
    );
  }
  check(pausedGap(hp, vp) < 100, `paused: web viewer ${pausedGap(hp, vp).toFixed(0)} ms from the host`);
  const winPaused = winRows.filter((r) => r.t > pausedAt - 1500 && r.t < pausedAt).at(-1);
  check(
    winPaused && pausedGap(hp, winPaused.pos) < 100,
    `paused: Windows viewer ${winPaused ? pausedGap(hp, winPaused.pos).toFixed(0) : "?"} ms from the host`,
  );
  kino.kill();
  kino = null;
  await host
    .getByRole("button", { name: "Leave" })
    .click()
    .catch(() => {});

  // ---- Scenario B: Windows host, two web viewers ------------------------------------------------------------------

  console.log("\nScenario B: Windows host (autoplay, seek to 100 s after 40 s), two web viewers");
  const winLogB = join(work, "windows-host.csv");
  const codeFile = join(work, "code.txt");
  writeFileSync(codeFile, "");
  kino = windowsClient(
    [
      file,
      "--profile",
      "cross-host",
      "--name",
      "Windows host",
      "--theatre",
      theatre,
      "--create",
      "Cross sync B",
      "--autoplay",
      "--codefile",
      codeFile,
      "--seeks",
      "40=100",
    ],
    winLogB,
  );
  let codeB = "";
  for (let i = 0; i < 60 && !/^[0-9A-Z]{6}$/.test(codeB); i++) {
    await sleep(1000);
    codeB = readFileSync(codeFile, "utf8").trim();
  }
  check(/^[0-9A-Z]{6}$/.test(codeB), `Windows host created ${codeB}`);
  const v1 = await webClient("Web viewer 1");
  const v2 = await webClient("Web viewer 2");
  await Promise.all([v1, v2].map((p) => p.goto(`${app}/${q}#local/${codeB}`)));
  await Promise.all([v1, v2].map((p) => chooseCopy(p, video)));
  const joinedAt = now();
  await Promise.all([record(v1), record(v2)]);
  await sleep(70_000); // the host's scripted seek lands in this window
  const endB = now();
  const hostRows = windowsSamples(winLogB);
  const seekAt = hostRows.events.find((e) => e.text.startsWith("host seek to 100"))?.t;
  check(Boolean(seekAt), "the Windows host seeked to 100 s");
  const marksB = [{ what: "joining", at: joinedAt }, ...(seekAt ? [{ what: "the host's seek", at: seekAt }] : [])];
  for (const [name, p] of [
    ["web viewer 1", v1],
    ["web viewer 2", v2],
  ]) {
    report(
      name,
      gaps(
        hostRows,
        (await samplesOf(p)).filter((s) => !s.paused),
      ),
      marksB,
      endB,
      (m) => (m.what === "joining" ? 20_000 : 10_000),
    );
  }
} finally {
  kino?.kill();
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exitCode = failures ? 1 : 0;
