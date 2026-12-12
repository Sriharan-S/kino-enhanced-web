// Browser end-to-end test: two headless browser profiles (host and viewer) in one screen, playing a generated video.
//   npm run build && npx wrangler dev --port 4173 --inspector-port 9230   (the app and its Worker, in one terminal)
//   npx wrangler dev                                 (theatre, in the main repo's theatre/)
//   node scripts/e2e.mjs [appUrl] [theatreUrl] [screenshotDir]
// Uses the installed Microsoft Edge (or Chrome with KINO_BROWSER=chrome); nothing is downloaded.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const app = process.argv[2] ?? "http://localhost:4173";
const theatre = process.argv[3] ?? "http://127.0.0.1:8787";
const shots = process.argv[4] ?? null;
const channel = process.env.KINO_BROWSER === "chrome" ? "chrome" : "msedge";
const muxer = readFileSync(new URL("../node_modules/webm-muxer/build/webm-muxer.js", import.meta.url), "utf8");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
// In GitHub Actions, failures also become annotations, which anyone can read on the run page.
const annotate = (text) =>
  process.env.GITHUB_ACTIONS && console.log(`::error title=Browser test::${text.replace(/\r?\n/g, " ").slice(0, 900)}`);
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) {
    failures++;
    annotate(`FAIL ${what}`);
  }
};

// A stand-in for Google Drive (spec §13.4): answers HEAD with an empty web page, and GET (ranged or not) with the file,
// its name in Content-Disposition, CORS for everyone and Cross-Origin-Resource-Policy: same-site, as Drive did when
// measured (2026-12-12). It is on 127.0.0.1 while the app is on localhost: another site, so a plain <video> load is
// blocked. Files by ?id=; the test's own generated media only.
const driveFiles = new Map();
const drive = createServer((req, res) => {
  req.on("error", () => {});
  res.on("error", () => {});
  const common = {
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "same-site",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Accept-Ranges": "bytes",
  };
  const f = driveFiles.get(new URL(req.url, "http://drive").searchParams.get("id"));
  if (!f) return res.writeHead(404, common).end();
  if (req.method === "HEAD")
    return res.writeHead(200, { ...common, "Content-Type": "text/html; charset=utf-8", "Content-Length": "0" }).end();
  if (req.method !== "GET") return res.writeHead(405).end(); // no preflight answers: the probe must not need one
  const total = f.bytes.length;
  const file = { ...common, "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${f.name}"` };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
  if (!m) return res.writeHead(200, { ...file, "Content-Length": total }).end(f.bytes);
  const start = Number(m[1]);
  const end = Math.min(total - 1, m[2] ? Number(m[2]) : total - 1);
  if (start >= total) return res.writeHead(416, { ...common, "Content-Range": `bytes */${total}` }).end();
  res
    .writeHead(206, { ...file, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${total}` })
    .end(f.bytes.subarray(start, end + 1));
});
await new Promise((r) => drive.listen(0, "127.0.0.1", r));
const driveLink = (id) => `http://127.0.0.1:${drive.address().port}/download?id=${id}&export=download&confirm=t`;

const browser = await chromium.launch({ channel, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  const open = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, bypassCSP: true }); // the test injects its video encoder
    // Runs in every frame; YouTube's sandboxed frames deny storage, so skip them quietly.
    await ctx.addInitScript((n) => {
      try {
        localStorage.setItem("kino.name", n);
      } catch {
        /* not our frame */
      }
    }, name);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log(`[${name}] page error: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && console.log(`[${name}] console: ${m.text()}`));
    return page;
  };
  const host = await open("Host");
  const viewer = await open("Viewer");
  const q = `?theatre=${encodeURIComponent(theatre)}`;
  await host.goto(`${app}/${q}`);

  // A 90 s VP8 test video with a burned-in timecode, encoded in the page (WebCodecs) and muxed with webm-muxer.
  await host.addScriptTag({ content: muxer });
  const b64 = await host.evaluate(async () => {
    const W = 320,
      H = 180,
      FPS = 25,
      SECONDS = 90;
    const { Muxer, ArrayBufferTarget } = window.WebMMuxer;
    const target = new ArrayBufferTarget();
    const mux = new Muxer({ target, video: { codec: "V_VP8", width: W, height: H, frameRate: FPS } });
    const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (e) => console.error(e) });
    enc.configure({ codec: "vp8", width: W, height: H, bitrate: 200_000, framerate: FPS });
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d");
    for (let i = 0; i < FPS * SECONDS; i++) {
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
  });
  const video = Buffer.from(b64, "base64");
  check(video.length > 10_000, `generated test video (${(video.length / 1024).toFixed(0)} KB)`);

  // About (C-20.7): version and the deployed commit, the same one /version.json names.
  await host.getByRole("button", { name: "About", exact: true }).click();
  const about = (await host.locator(".about").textContent()) ?? "";
  const deployed = await host.evaluate(() => fetch("/version.json", { cache: "no-store" }).then((r) => r.json()));
  check(
    about.includes(`version ${deployed.version}`) && about.includes(deployed.commit),
    `About shows the version and commit (${deployed.version}, ${deployed.commit})`,
  );
  check(/GPL, version 3 or later/.test(about) && /Stays on this device/.test(about), "About has the licence and what is stored where");
  await host.getByRole("button", { name: "Close", exact: true }).click();

  // Update notice (C-20.4): a different deployed commit offers Reload, and nothing reloads by itself.
  await host.route("**/version.json", (r) => r.fulfill({ json: { version: "9.9.9", commit: "fffffff" } }));
  await host.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const bar = await host
    .locator(".update-bar")
    .textContent({ timeout: 5000 })
    .catch(() => null);
  check(/new version of Kino.*Reload/.test(bar ?? ""), `a newer deployment offers Reload (${bar})`);
  await host.getByRole("button", { name: "Later", exact: true }).click();
  await host.unroute("**/version.json");

  // Host creates a screen and opens the file.
  await host.getByRole("button", { name: /Create a screen/ }).click();
  await host.getByPlaceholder("Movie night").fill("Browser e2e");
  await host.locator(".dialog .actions .primary").click();
  await host
    .locator(".topbar")
    .waitFor()
    .catch(async (e) => {
      throw new Error(`no screen view; page says: ${await host.locator("#root").innerText()}`, { cause: e });
    });
  const code = (await host.locator(".topbar .screen-name").getAttribute("data-code")).trim();
  check(/^[0-9A-Z]{6}$/.test(code), `host created screen ${code}`);

  // Resume (C-13.21): the host watched this file before; seeded here, the offer shows when the item starts.
  await host.evaluate(() => localStorage.setItem("kino.resume", JSON.stringify({ "Test Clip.webm|90": { pos: 42, at: Date.now() } })));
  const [chooser] = await Promise.all([host.waitForEvent("filechooser"), host.getByRole("button", { name: "Open files…" }).click()]);
  await chooser.setFiles({ name: "Test Clip.webm", mimeType: "video/webm", buffer: video });
  await host.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 15_000 });
  check(true, "host's file loaded");
  const offer = await host
    .locator(".resume-offer")
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  check(/You were at 0:42 last time.*Resume from 0:42/.test(offer ?? ""), `the host is offered to resume (${offer})`);
  await host.locator(".resume-offer").getByRole("button", { name: "Dismiss" }).click();
  check((await host.locator(".resume-offer").count()) === 0, "and can dismiss it; nothing moved by itself");

  // Viewer joins by invite link and picks their copy (different name, same length → likely match).
  await viewer.goto(`${app}/${q}#local/${code}`);
  await viewer.getByText("Choose your copy").waitFor({ timeout: 15_000 });
  const [vc] = await Promise.all([viewer.waitForEvent("filechooser"), viewer.getByRole("button", { name: "Choose file…" }).click()]);
  await vc.setFiles({ name: "my copy.webm", mimeType: "video/webm", buffer: video });
  await viewer.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 15_000 });
  check(true, "viewer joined and loaded their copy");

  // A second tab of the host's browser (WEB-3.P1): joining would take the first tab's seat, so it asks first.
  const tab2 = await host.context().newPage();
  await tab2.goto(`${app}/${q}#local/${code}`);
  const asked = await tab2
    .getByRole("dialog", { name: "Kino is open in another tab" })
    .textContent({ timeout: 15_000 })
    .catch(() => null);
  check(/Browser e2e/.test(asked ?? ""), `a second tab is asked before taking the seat (${asked?.slice(0, 60)}…)`);
  await tab2.getByRole("button", { name: "Cancel", exact: true }).click();
  await tab2.close();
  check((await host.locator(".topbar").count()) === 1, "the first tab stays in the screen");

  const state = (p) =>
    p.evaluate(() => ({ t: document.querySelector("video").currentTime, paused: document.querySelector("video").paused }));
  const both = async () => {
    const [h, v] = await Promise.all([state(host), state(viewer)]);
    return { h, v, gap: Math.abs(h.t - v.t) };
  };

  // Play.
  await host.locator("body").press(" ");
  await sleep(5000);
  let s = await both();
  check(!s.h.paused && !s.v.paused, `both playing (host ${s.h.t.toFixed(2)} s, viewer ${s.v.t.toFixed(2)} s)`);
  check(s.gap < 0.1, `in sync after play: ${(s.gap * 1000).toFixed(0)} ms apart`);

  // Seek +20 s (4 × →).
  for (let i = 0; i < 4; i++) await host.locator("body").press("ArrowRight");
  await sleep(4000);
  s = await both();
  check(s.h.t > 25, `host jumped ahead (${s.h.t.toFixed(2)} s)`);
  check(s.gap < 0.1, `in sync after seek: ${(s.gap * 1000).toFixed(0)} ms apart`);
  await sleep(5500); // one save period
  const saved = await viewer.evaluate(() => JSON.parse(localStorage.getItem("kino.resume") ?? "{}"));
  const savedPos = Object.values(saved)[0]?.pos ?? 0;
  check(savedPos > 20, `the viewer's position is saved while playing (${savedPos} s)`);

  // Watch for a while: drift stays small.
  await sleep(8000);
  s = await both();
  check(s.gap < 0.08, `still in sync 8 s later: ${(s.gap * 1000).toFixed(0)} ms apart`);
  // Sync details (C-20.8): off by default (a release shows only the media, the controls and the notices); on shows
  // the drift and speed numbers; the choice is remembered on this device. They sit in Picture and sound.
  await viewer.getByTitle("Personal sync offset").click();
  const details = viewer.getByLabel(/Show sync details/);
  check(!(await details.isChecked()), "sync details are off by default");
  const quiet =
    (await viewer
      .locator(".sync-readout")
      .first()
      .textContent({ timeout: 500 })
      .catch(() => "")) ?? "";
  check(!/ ms|%/.test(quiet), `sync details off: no numbers in the readout ("${quiet}")`);
  await details.check();
  await sleep(600);
  const readout = (await viewer.locator(".sync-readout").first().textContent()) ?? "";
  check(/ ms/.test(readout), `sync details on: drift shown (${readout})`);
  check((await viewer.evaluate(() => localStorage.getItem("kino.syncDetails"))) === "1", "sync details choice remembered");

  // Personal offset (C-11.20): +500 ms makes this viewer's target 0.5 s later; it is remembered locally.
  for (let i = 0; i < 10; i++) await viewer.getByRole("button", { name: "+50", exact: true }).click();
  await sleep(1500);
  const offsetDrift = await viewer.locator(".sync-readout").first().textContent();
  const stored = await viewer.evaluate(() => localStorage.getItem("kino.offsetMs"));
  check(stored === "500", `offset remembered locally (${stored})`);
  const driftMs = Number(/([+-]\d+) ms/.exec(offsetDrift ?? "")?.[1] ?? "0");
  check(
    Math.abs(driftMs + 500) < 150 || /Catching|Jumping|Settling/.test(offsetDrift ?? ""),
    `offset applied to the target (${offsetDrift})`,
  );
  await viewer.getByRole("button", { name: "Reset", exact: true }).click();

  // Picture settings (C-16.1 to C-16.3, C-16.6): Fill covers the box; it is remembered on this device; Reset undoes it.
  await viewer.getByLabel("Fit", { exact: true }).selectOption("fill");
  await sleep(300);
  const filled = await viewer.evaluate(() => {
    const box = document.querySelector(".video-box");
    const v = box?.querySelector("video");
    return box && v ? { bw: box.clientWidth, bh: box.clientHeight, vw: v.offsetWidth, vh: v.offsetHeight } : null;
  });
  check(!!filled && filled.vw >= filled.bw - 1 && filled.vh >= filled.bh - 1, `Fill covers the picture box (${JSON.stringify(filled)})`);
  const savedView = await viewer.evaluate(() => localStorage.getItem("kino.view"));
  check(/"fit":"fill"/.test(savedView ?? ""), `picture settings remembered (${savedView})`);
  // An override for this file: the zoom goes there, and the defaults keep Fill at 100%.
  await viewer.getByLabel("Remember for this file only").check();
  await viewer.getByLabel("Zoom in percent").fill("200");
  await sleep(300);
  const zoomed = await viewer.evaluate(() => document.querySelector(".video-box video")?.offsetWidth ?? 0);
  check(!!filled && zoomed > filled.vw * 1.9, `zoom 200% doubles the picture (${filled?.vw} → ${zoomed} px)`);
  const split = await viewer.evaluate(() => ({
    defaults: localStorage.getItem("kino.view"),
    file: Object.keys(localStorage)
      .filter((k) => k.startsWith("kino.view.file."))
      .map((k) => localStorage.getItem(k))
      .join(),
  }));
  check(
    /"zoom":2,/.test(split.file) && /"zoom":1,/.test(split.defaults ?? ""),
    `"Remember for this file only" keeps the zoom for this file (${JSON.stringify(split)})`,
  );
  await viewer.getByRole("button", { name: "Reset to defaults" }).click();
  await sleep(300);
  const back = await viewer.evaluate(() => document.querySelector(".video-box video")?.offsetWidth ?? 0);
  check(Math.abs(back - (filled?.vw ?? 0)) < 2, `Reset to defaults drops the override: Fill at 100% again (${back} px)`);
  await viewer.getByRole("button", { name: "Reset to defaults" }).click();
  check((await viewer.evaluate(() => localStorage.getItem("kino.view"))) === null, "and a second time resets the defaults");
  await viewer.getByTitle("Personal sync offset").click();
  await sleep(4000);

  // Statuses reach the host.
  const statuses = await host.locator(".side .list-item").allTextContents();
  console.log(`     host's viewer list: ${statuses.join(" | ")}`);
  check(
    statuses.some((t) => t.includes("Viewer") && t.includes("in sync")),
    "viewer shows as in sync for the host",
  );

  // Pause.
  await host.locator("body").press(" ");
  await sleep(1500);
  s = await both();
  check(s.h.paused && s.v.paused, "both paused");
  check(s.gap < 0.06, `paused at the same frame: ${(s.gap * 1000).toFixed(0)} ms apart`);

  if (shots) {
    await host.screenshot({ path: join(shots, "e2e-host.png") });
    await viewer.screenshot({ path: join(shots, "e2e-viewer.png") });
  }

  // Playback commands the host sends, to check that one action sends exactly one.
  await host.evaluate(() => {
    window.__sent = [];
    const orig = WebSocket.prototype.send;
    window.__seeks = [];
    WebSocket.prototype.send = function (d) {
      window.__ws = this; // the screen's socket, for a pause that comes from no input on this page
      let text = typeof d === "string" ? d : "";
      // A role the theatre must refuse (ranked 1000, above any custom role), to see the refusal on the roles page.
      if (window.__refuseRole && /"type":"roles.create"/.test(text)) d = text = text.replace(/"position":\d+/, '"position":1000');
      const m = /"type":"(play|pause)"/.exec(text);
      if (m) window.__sent.push(m[1]);
      const seek = /"type":"seek".*?"to":([-\d.e]+)/.exec(text);
      if (seek) window.__seeks.push(Number(seek[1]));
      return orig.call(this, d);
    };
  });
  const hostSent = () => host.evaluate(() => window.__sent.splice(0));

  // A double-click on the picture is fullscreen only: it doesn't play and pause for everyone.
  await host.locator("video").dblclick();
  await sleep(1500);
  const dblFull = await host.evaluate(() => !!document.fullscreenElement);
  if (dblFull) await host.evaluate(() => document.exitFullscreen());
  await sleep(300);
  const dblSent = (await hostSent()).join(",");
  check(dblSent === "" && dblFull, `a double-click on the video toggles fullscreen and sends no play or pause (${dblFull}, "${dblSent}")`);
  // A single click on the picture plays or pauses nothing (C-12.14, owner 2026-12-12): the play button, Space and K do.
  await host.locator("video").click();
  await sleep(1500);
  const clickSent = (await hostSent()).join(",");
  check(clickSent === "", `a single click on the video sends nothing ("${clickSent}")`);
  await host.getByTitle("Play (Space or K)").click();
  await sleep(1500);
  check((await hostSent()).join(",") === "play", "the play button plays");
  // Space while the play button has focus presses it once (not the button and the shortcut both).
  await host.getByTitle("Pause (Space or K)").click();
  await sleep(1000);
  await host.getByTitle("Play (Space or K)").press(" ");
  await sleep(1500);
  const pressed = (await hostSent()).join(",");
  check(pressed === "pause,play", `clicking the play button, then Space on it, toggles twice in all (${pressed})`);
  await host.locator("body").press(" ");
  await sleep(1500);
  check((await hostSent()).join(",") === "pause", "Space elsewhere toggles once");

  // Touch (C-12.8, C-12.14): a tap plays or pauses nothing; a double tap is fullscreen only.
  // Chrome's own touch input (DevTools protocol), as a phone sends it: pointer events of type "touch", then a click.
  const cdp = await host.context().newCDPSession(host);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const touchTap = async (x, y) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await sleep(40);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const videoCentre = async () => {
    const b = await host.locator(".video-box video").boundingBox();
    return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
  };
  {
    const [x, y] = await videoCentre();
    await touchTap(x, y);
    await sleep(150);
    const early = await host.evaluate(() => window.__sent.length);
    await sleep(1350);
    const tapped = (await hostSent()).join(",");
    check(early === 0 && tapped === "", `a tap on the video sends nothing (${early}, "${tapped}")`);
    await touchTap(x, y);
    await sleep(120);
    await touchTap(x, y);
    await sleep(1500);
    const full = await host.evaluate(() => !!document.fullscreenElement);
    if (full) await host.evaluate(() => document.exitFullscreen());
    await sleep(300);
    const doubled = (await hostSent()).join(",");
    check(doubled === "" && full, `a double tap goes fullscreen and sends no play or pause (${full}, "${doubled}")`);
  }
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });

  // ↓ and ↑ step this device's volume by 5% (C-12.7); Home restarts the item for everyone.
  const volume = () => host.evaluate(() => ({ v: document.querySelector("video").volume, m: document.querySelector("video").muted }));
  const vol0 = await volume();
  await host.locator("body").press("ArrowDown");
  const vol1 = await volume();
  await host.locator("body").press("ArrowUp");
  const vol2 = await volume();
  await host.evaluate((m) => (document.querySelector("video").muted = m), vol0.m);
  check(
    Math.abs(vol0.v - 0.05 - vol1.v) < 0.001 && Math.abs(vol2.v - vol0.v) < 0.001,
    `↓ and ↑ step the volume by 5% (${vol0.v} → ${vol1.v} → ${vol2.v})`,
  );
  await host.evaluate(() => window.__seeks.splice(0));
  await host.locator("body").press("Home");
  await sleep(1000);
  const homeSeeks = await host.evaluate(() => window.__seeks.splice(0));
  check(homeSeeks.length === 1 && homeSeeks[0] === 0, `Home sends one seek to 0 (${homeSeeks.join(",")})`);

  // Seek bar preview (C-12.4): hovering the middle shows about half the clip's length.
  const seekBox = await host.locator(".controls .seek").boundingBox();
  await host.mouse.move(seekBox.x + seekBox.width / 2, seekBox.y + seekBox.height / 2);
  const preview = await host
    .locator(".seek-preview")
    .textContent({ timeout: 3000 })
    .catch(() => null);
  const clipLength = await host.evaluate(() => document.querySelector("video").duration);
  const previewSeconds = preview ? preview.split(":").reduce((a, n) => a * 60 + Number(n), 0) : NaN;
  check(
    Math.abs(previewSeconds - clipLength / 2) <= 1.5,
    `hovering the seek bar shows the time there (${preview} of ${clipLength.toFixed(0)} s)`,
  );
  await host.mouse.move(seekBox.x + seekBox.width / 2, seekBox.y - 200);

  // Fullscreen (C-12.13): the bars fade after 3 s without input while playing, and come back on a mouse move.
  await host.locator("body").press("f");
  await sleep(500);
  if (await host.evaluate(() => !!document.fullscreenElement)) {
    // The pointer is still on the play button from the clicks above, and the bars stay while it rests on them.
    const box = await host.locator(".video-box").boundingBox();
    await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    check(!(await host.evaluate(() => document.querySelector(".stage")?.classList.contains("idle"))), "fullscreen controls show at first");
    await host.locator("body").press(" ");
    // The 3 s count from when it plays (the start is scheduled by the theatre), then up to a 1 s re-check.
    await sleep(2500);
    const early = await host.evaluate(() => document.querySelector(".stage")?.classList.contains("idle"));
    const hidden =
      !early &&
      (await host
        .waitForFunction(() => document.querySelector(".stage")?.classList.contains("idle"), null, { timeout: 4000 })
        .then(
          () => true,
          () => false,
        ));
    await host.mouse.move(300, 300);
    await host.mouse.move(320, 310);
    await sleep(300);
    const shown = await host.evaluate(() => !document.querySelector(".stage")?.classList.contains("idle"));
    check(hidden && shown, `fullscreen controls hide after 3 s while playing, and a mouse move brings them back (${hidden}, ${shown})`);
    // A tap while they are hidden only brings them back: it doesn't pause for everyone (C-12.8).
    const hiddenAgain = await host
      .waitForFunction(() => document.querySelector(".stage")?.classList.contains("idle"), null, { timeout: 6000 })
      .then(
        () => true,
        () => false,
      );
    await hostSent();
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const [tx, ty] = await videoCentre();
    await touchTap(tx, ty);
    await sleep(800);
    const wokeByTap = await host.evaluate(() => !document.querySelector(".stage")?.classList.contains("idle"));
    const sentByTap = (await hostSent()).join(",");
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    check(
      hiddenAgain && wokeByTap && sentByTap === "",
      `in fullscreen, a tap while the bars are hidden only brings them back (${hiddenAgain}, ${wokeByTap}, "${sentByTap}")`,
    );
    // The same for a mouse click (C-12.13): it wakes the bars and doesn't pause for everyone.
    const isIdle = () => host.evaluate(() => !!document.querySelector(".stage")?.classList.contains("idle"));
    const waitIdle = () =>
      host
        .waitForFunction(() => document.querySelector(".stage")?.classList.contains("idle"), null, { timeout: 6000 })
        .then(
          () => true,
          () => false,
        );
    const hidden3 = await waitIdle();
    await host.mouse.click(tx, ty);
    await sleep(800);
    const clickWoke = !(await isIdle());
    const sentByClick = (await hostSent()).join(",");
    check(
      hidden3 && clickWoke && sentByClick === "",
      `in fullscreen, a click while the bars are hidden only brings them back (${hidden3}, ${clickWoke}, "${sentByClick}")`,
    );
    // A pause from elsewhere (sent straight on the socket, no input on this page) brings them back and keeps them
    // (C-12.13).
    const hidden4 = await waitIdle();
    await host.evaluate(() => window.__ws.send(JSON.stringify({ type: "pause", data: {} })));
    const backOnPause = await host
      .waitForFunction(
        () => !document.querySelector(".stage")?.classList.contains("idle") && document.querySelector("video")?.paused,
        null,
        {
          timeout: 5000,
        },
      )
      .then(
        () => true,
        () => false,
      );
    await sleep(3500);
    const stayed = !(await isIdle());
    check(
      hidden4 && backOnPause && stayed,
      `a pause from elsewhere brings the fullscreen bars back, and they stay (${hidden4}, ${backOnPause}, ${stayed})`,
    );
    await host.evaluate(() => document.exitFullscreen());
    await sleep(1000);
    await hostSent();
  } else {
    console.log("     (skipped: this browser didn't enter fullscreen)");
  }

  // Diagnostics (screen settings): a log of anchors, commands and player actions, downloaded as a text file.
  await viewer.getByRole("button", { name: "Screen settings", exact: true }).click();
  const [dl] = await Promise.all([viewer.waitForEvent("download"), viewer.getByRole("button", { name: "Download diagnostics" }).click()]);
  const logText = readFileSync(await dl.path(), "utf8");
  check(
    /^# Kino web/m.test(logText) &&
      /recv\s+anchor \{/.test(logText) &&
      /player\s+(seek|play|pause)/.test(logText) &&
      /video\s+seeked/.test(logText),
    `diagnostics download has anchors, player actions and video events (${logText.split("\n").length} lines)`,
  );
  check(!logText.includes("my copy.webm"), "diagnostics don't contain local file names");
  await viewer.locator(".dialog").getByRole("button", { name: "Done" }).click();
  // The host added the clip, so its commands carried the name; the log mustn't.
  await host.getByRole("button", { name: "Screen settings", exact: true }).click();
  const [hostDl] = await Promise.all([host.waitForEvent("download"), host.getByRole("button", { name: "Download diagnostics" }).click()]);
  const hostLog = readFileSync(await hostDl.path(), "utf8");
  check(/send\s+load/.test(hostLog) && !hostLog.includes("Test Clip"), "the host's diagnostics don't contain the file it added");
  await host.locator(".dialog").getByRole("button", { name: "Done" }).click();

  // Media keys go through the screen: the OS media overlay shows the current item (C-12.10).
  const title = await host.evaluate(() => navigator.mediaSession?.metadata?.title ?? null);
  check(title === "Test Clip.webm", `media session shows the current item (${title})`);

  // Chat (C-18): a message from the host shows as unread for the viewer, then in their Chat tab.
  await host.getByRole("tab", { name: /^Chat/ }).click();
  await host.getByLabel("Chat message").fill("hello from the host");
  await host.getByLabel("Chat message").press("Enter");
  const badge = await viewer
    .locator(".panel-tabs .unread")
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  check(badge === "1", `viewer's Chat tab shows 1 unread (${badge})`);
  // With the chat out of view, it also pops up over the video, bottom right (C-18.8).
  const pop = await viewer
    .locator(".chat-pop", { hasText: "hello from the host" })
    .textContent({ timeout: 5000 })
    .catch(() => null);
  check(!!pop, `the message pops up over the viewer's video (${pop})`);
  const corner = await viewer.evaluate(() => {
    const box = document.querySelector(".video-box")?.getBoundingClientRect();
    const p = document.querySelector(".chat-pop")?.getBoundingClientRect();
    return box && p
      ? { right: Math.round(box.right - p.right), bottom: Math.round(box.bottom - p.bottom), left: Math.round(p.left - box.left) }
      : null;
  });
  check(
    !!corner && corner.right < 30 && corner.bottom < 30 && corner.left > 100,
    `it sits at the bottom right (${JSON.stringify(corner)})`,
  );
  const look = await viewer.evaluate(() => {
    const p = document.querySelector(".chat-pop");
    return {
      outline: p ? getComputedStyle(p).outlineStyle : null,
      avatar: p?.querySelector(".chat-pop-avatar")?.textContent ?? null,
      who: p?.querySelector(".chat-pop-who")?.textContent ?? null,
      sameColour:
        !!p &&
        getComputedStyle(p.querySelector(".chat-pop-avatar")).backgroundColor === getComputedStyle(p.querySelector(".chat-pop-who")).color,
    };
  });
  check(
    look.avatar === "H" && look.who === "Host" && look.sameColour && look.outline === "none",
    `the bubble has the initial and the name in one colour, and no outline (${JSON.stringify(look)})`,
  );
  check((await viewer.locator(".attention-glow").count()) === 0, "out of fullscreen the video's edge doesn't glow");
  // The mute icon shows only while the pointer is near the bubbles.
  const popBox = await viewer.locator(".chat-pop").first().boundingBox();
  const vbox = await viewer.locator(".video-box").boundingBox();
  const muteOpacity = () => viewer.evaluate(() => getComputedStyle(document.querySelector(".chat-pop-mute")).opacity);
  await viewer.mouse.move(vbox.x + vbox.width - 20, vbox.y + 20);
  await sleep(300);
  const far = await muteOpacity();
  await viewer.mouse.move(popBox.x - 20, popBox.y + popBox.height / 2);
  await sleep(300);
  const near = await muteOpacity();
  if (shots)
    await viewer.screenshot({
      path: join(shots, "e2e-popup.png"),
      clip: { x: vbox.x + vbox.width - 520, y: vbox.y + vbox.height - 160, width: 520, height: 160 },
    });
  check(far === "0" && near === "1", `the mute icon shows only near the pop-ups (far ${far}, near ${near})`);
  // A click on the bubble opens the chat.
  await viewer.locator(".chat-pop .chat-pop-body").first().click();
  const chatOpen = await viewer
    .waitForFunction(() => document.querySelector("[role=tab][aria-selected=true]")?.textContent?.startsWith("Chat"), null, {
      timeout: 5000,
    })
    .then(
      () => true,
      () => false,
    );
  check(chatOpen, "clicking a pop-up opens the Chat tab");
  const got = await viewer
    .locator(".msg .text", { hasText: "hello from the host" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(got, "viewer sees the host's message");
  check((await viewer.locator(".panel-tabs .unread").count()) === 0, "opening Chat clears the unread count");
  const history = await viewer.locator(".msg.system", { hasText: "Now playing" }).count();
  check(history > 0, "a late joiner sees messages from before they joined (history)");
  const systemCount = await host.locator(".msg.system").count();
  check(systemCount > 0, `system messages are shown (${systemCount})`);

  // In fullscreen a new pop-up makes the edge of the video glow: a 3 px inset outline in the sender's colour that
  // pulses, then goes after 2 s; a new pop-up restarts it. The bubble itself looks as it does windowed (C-18.8). The
  // Chat tab is open, but in fullscreen it isn't in view.
  await viewer.evaluate(() => document.activeElement?.blur());
  await viewer.locator("body").press("f");
  await sleep(500);
  if (await viewer.evaluate(() => !!document.fullscreenElement)) {
    await host.getByLabel("Chat message").fill("hello in fullscreen");
    await host.getByLabel("Chat message").press("Enter");
    await viewer
      .locator(".chat-pop", { hasText: "hello in fullscreen" })
      .waitFor({ timeout: 10_000 })
      .catch(() => {});
    const glowNow = () =>
      viewer.evaluate(() => {
        const p = [...document.querySelectorAll(".chat-pop")].find((x) => x.textContent.includes("hello in fullscreen"));
        const g = document.querySelector(".attention-glow");
        const box = document.querySelector(".video-box").getBoundingClientRect();
        if (!g) return { glow: false, bubbleOutline: p ? getComputedStyle(p).outlineStyle : null };
        const cs = getComputedStyle(g);
        const r = g.getBoundingClientRect();
        const controls = document.querySelector(".controls");
        return {
          glow: true,
          border: `${cs.borderTopWidth} ${cs.borderTopStyle}`,
          inColour: !!p && cs.borderTopColor === getComputedStyle(p.querySelector(".chat-pop-avatar")).backgroundColor,
          covers:
            Math.abs(r.left - box.left) < 1 &&
            Math.abs(r.top - box.top) < 1 &&
            Math.abs(r.width - box.width) < 1 &&
            Math.abs(r.height - box.height) < 1,
          clicks: cs.pointerEvents,
          below:
            Number(cs.zIndex) < Number(getComputedStyle(controls).zIndex) &&
            Number(cs.zIndex) < Number(getComputedStyle(document.querySelector(".corner-stack")).zIndex),
          shadow: cs.boxShadow,
          bubbleOutline: p ? getComputedStyle(p).outlineStyle : null,
          opacity: Number(cs.opacity),
        };
      });
    await sleep(300);
    const early = await glowNow();
    // A second message during the glow restarts it (a new element).
    await viewer.evaluate(() => document.querySelector(".attention-glow")?.setAttribute("data-first", "1"));
    await sleep(700);
    await host.getByLabel("Chat message").fill("again in fullscreen");
    await host.getByLabel("Chat message").press("Enter");
    await viewer
      .locator(".chat-pop", { hasText: "again in fullscreen" })
      .waitFor({ timeout: 10_000 })
      .catch(() => {});
    const restarted = await viewer.evaluate(() => {
      const g = document.querySelector(".attention-glow");
      return !!g && !g.dataset.first;
    });
    await sleep(2400);
    const later = await glowNow();
    check(
      early.glow &&
        early.border === "3px solid" &&
        early.inColour &&
        early.covers &&
        early.clicks === "none" &&
        early.below &&
        early.shadow === "none" &&
        early.bubbleOutline === "none" &&
        early.opacity > 0 &&
        restarted &&
        !later.glow,
      `in fullscreen a new pop-up makes the video's edge glow in the sender's colour, a new one restarts it, and it goes (${JSON.stringify(early)}, restarted ${restarted} → ${JSON.stringify(later)})`,
    );
    if (shots) await viewer.screenshot({ path: join(shots, "e2e-glow.png") }).catch(() => {});
    await viewer.evaluate(() => document.exitFullscreen());
    await sleep(500);
  } else console.log("     (skipped the fullscreen pop-up: this browser didn't enter fullscreen)");

  // A pasted GIF link is sent as a GIF, without a GIPHY key (C-18.5).
  await viewer.getByLabel("Chat message").fill("https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif");
  await viewer.getByLabel("Chat message").press("Enter");
  const gifShown = await host
    .locator(".msg img.gif")
    .waitFor({ state: "attached", timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(gifShown, "a pasted GIF link arrives as a GIF");
  check((await host.locator(".chat-pop").count()) === 0, "no pop-up while the chat is in view");

  // A reaction floats over everyone's video (C-18.3).
  await viewer.getByTitle("React 🎉").click();
  const floated = await host
    .locator(".float-reaction", { hasText: "🎉" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(floated, "a reaction floats over the host's video");

  // Any emoji (feature react.emoji, C-18.3): the host picks one from the picker and it floats on the viewer's video;
  // then it leads the host's quick bar.
  const anyEmoji = await fetch(`${theatre}/info`)
    .then((r) => r.json())
    .then((i) => (i.features ?? []).includes("react.emoji"))
    .catch(() => false);
  if (anyEmoji) {
    await host.getByRole("button", { name: "More reactions" }).click();
    await host.getByLabel("Search emoji").fill("unicorn");
    await host.locator(".emoji-picker").getByRole("button", { name: "unicorn", exact: true }).click();
    const unicorn = await viewer
      .locator(".float-reaction", { hasText: "🦄" })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(unicorn, "an emoji from the picker floats over the other tab's video");
    const first = await host.locator(".reaction-bar .btn").first().getAttribute("title");
    const slots = await host.locator('.reaction-bar .btn[title^="React "]').count();
    check(first === "React 🦄" && slots === 8, `the picked emoji leads the quick bar of 8 (${first}, ${slots})`);
  } else console.log("     (skipped the emoji picker: the theatre doesn't list react.emoji)");
  if (shots) await host.screenshot({ path: join(shots, "e2e-chat.png") });

  // Over the chat limit (5 messages per 5 s), the notice shows next to the input (C-18.7).
  for (let i = 1; i <= 6; i++) {
    await host.getByLabel("Chat message").fill(`quick ${i}`);
    await host.getByLabel("Chat message").press("Enter");
  }
  const slow = await host
    .locator(".chat-notice", { hasText: "Slow down" })
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  check(slow, 'going over the chat limit shows "Slow down a little" in the chat panel');
  await sleep(5500); // let the window pass before the next chat action

  // Only for you (C-18.9, C-18.10): the host hides the viewer's chat, then shows it again from the viewers list; then
  // mutes their pop-ups, and their messages still arrive in the chat.
  const quietMenu = async (item) => {
    await host.getByRole("tab", { name: /^Viewers/ }).click();
    await host.getByRole("button", { name: "Actions for Viewer" }).click();
    await host.locator(".menu").getByRole("menuitem", { name: item }).click();
  };
  await quietMenu("Hide their chat");
  check((await host.locator(".viewer", { hasText: "chat hidden" }).count()) === 1, "a hidden viewer is marked in the viewers list");
  await viewer.getByLabel("Chat message").fill("you can't see this");
  await viewer.getByLabel("Chat message").press("Enter");
  await viewer.getByTitle("React 👏").click();
  await sleep(1500);
  check(
    (await host.locator(".chat-pop").count()) === 0 && (await host.locator(".float-reaction", { hasText: "👏" }).count()) === 0,
    "a hidden viewer's messages and reactions don't show",
  );
  await host.getByRole("tab", { name: /^Chat/ }).click();
  check(
    (await host.locator(".msg .text", { hasText: "you can't see this" }).count()) === 0 &&
      (await host.getByText("from people you hid").count()) === 1,
    "the chat says messages are hidden, without them",
  );
  await quietMenu("Show their chat");
  await host.getByRole("tab", { name: /^Chat/ }).click();
  check(
    (await host.locator(".msg .text", { hasText: "you can't see this" }).count()) === 1,
    "showing their chat again brings the messages back",
  );
  await quietMenu("Mute chat pop-ups");
  await viewer.getByLabel("Chat message").fill("muted but here");
  await viewer.getByLabel("Chat message").press("Enter");
  await sleep(1500);
  check((await host.locator(".chat-pop").count()) === 0, "a muted viewer's message doesn't pop up");
  await host.getByRole("tab", { name: /^Chat/ }).click();
  check((await host.locator(".msg .text", { hasText: "muted but here" }).count()) === 1, "and is still in the chat");
  await quietMenu("Unmute chat pop-ups");

  // GIF search (C-18.4) goes through the app's own Worker (/api/gifs), which holds Kino's GIPHY key. With the key
  // (KINO_GIF_SEARCH=1: CI with the GIPHY_API_KEY secret) results come back; without it the picker says so.
  await host.getByRole("tab", { name: /^Chat/ }).click();
  await host.getByRole("button", { name: "GIF", exact: true }).click();
  check((await host.getByPlaceholder("GIPHY API key").count()) === 0, "there is no GIPHY key setting");
  if (process.env.KINO_GIF_SEARCH === "1") {
    const first = host.locator(".gif-cell").first();
    const found = await first.waitFor({ timeout: 15_000 }).then(
      () => true,
      () => false,
    );
    check(found, "GIPHY trending results appear in the picker");
    if (found) {
      await first.click();
      const two = await viewer
        .waitForFunction(() => document.querySelectorAll(".msg img.gif").length >= 2, null, { timeout: 10_000 })
        .then(
          () => true,
          () => false,
        );
      check(two, "a GIF picked from search reaches the viewer");
    }
  } else {
    const said = await host
      .locator(".gif-picker .error-text", { hasText: "GIF search isn't available here" })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(said, "without a GIPHY key on the server, the picker says GIF search isn't available");
    await host.locator(".gif-picker").getByRole("button", { name: "Close" }).click();
  }

  // A link the server refuses says so, instead of blaming the format.
  await host.getByRole("tab", { name: /^Playlist/ }).click();
  await host.getByRole("button", { name: "＋ Link" }).click();
  await host.getByPlaceholder("https://…").fill(`${theatre}/no-such-video.mp4`);
  await host.locator(".dialog .actions .primary").click();
  const badRow = host.locator(".side .list-item", { hasText: "no-such-video" });
  await badRow.waitFor();
  await badRow.getByTitle("Play now").click();
  const refusedText = await host
    .getByText(/The link answered 404/)
    .first()
    .waitFor({ timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
  check(refusedText, 'a refused link says "The link answered 404…"');
  await badRow.getByTitle("Remove").click();
  await badRow.waitFor({ state: "detached" });

  // A Google-Drive-like link (spec §13.4): named from its server's Content-Disposition (through /api/link), and loaded
  // in CORS mode, which Cross-Origin-Resource-Policy: same-site doesn't block (a plain load is: the control).
  driveFiles.set("clip", { bytes: video, name: "Fake Drive Clip.webm" });
  const plainBlocked = await host.evaluate(
    (u) =>
      new Promise((r) => {
        const v = document.createElement("video");
        v.muted = true;
        v.preload = "metadata";
        v.onloadedmetadata = () => r("loaded");
        v.onerror = () => r("blocked");
        setTimeout(() => r("timeout"), 8000);
        v.src = u;
      }),
    driveLink("clip"),
  );
  check(plainBlocked === "blocked", `control: a plain cross-site <video> load of the Drive-like link is blocked (${plainBlocked})`);
  await host.getByRole("button", { name: "＋ Link" }).click();
  await host.getByPlaceholder("https://…").fill(driveLink("clip"));
  await host.locator(".dialog .actions .primary").click();
  const driveRow = host.locator(".side .list-item", { hasText: "Fake Drive Clip.webm" });
  const driveNamed = await driveRow.waitFor({ timeout: 20_000 }).then(
    () => true,
    () => false,
  );
  const driveRows = (await host.locator(".side .list-item .name").allTextContents()).join(" | ");
  check(driveNamed, `a link is named from its server's Content-Disposition, not "download" (${driveRows})`);
  if (driveNamed) {
    await driveRow.getByTitle("Play now").click();
    const driveLoaded = await host
      .waitForFunction(
        (u) => {
          const v = document.querySelector("video");
          return v && v.currentSrc === u && v.readyState >= 1 && !v.error ? { cross: v.crossOrigin, d: v.duration } : false;
        },
        driveLink("clip"),
        { timeout: 20_000 },
      )
      .then(
        (h) => h.jsonValue(),
        () => null,
      );
    check(
      driveLoaded?.cross === "anonymous" && Math.abs(driveLoaded.d - 90) < 1,
      `and it loads in CORS mode despite CORP same-site (${JSON.stringify(driveLoaded)})`,
    );
  }
  // Remove it, however it was named.
  const driveAny = host.locator(".side .list-item", { hasText: /Fake Drive Clip\.webm|download/ });
  for (let n = await driveAny.count(); n > 0; n--) {
    await driveAny.first().getByTitle("Remove").click();
    await sleep(500);
  }
  const clipRow = host.locator(".side .list-item", { hasText: "Test Clip" });
  if (!(await clipRow.evaluate((e) => e.classList.contains("current")))) await clipRow.getByTitle("Play now").click();
  await host.waitForFunction(() => document.querySelector(".side .list-item.current")?.textContent?.includes("Test Clip"), null, {
    timeout: 10_000,
  });

  // YouTube (C-14.5): the official player takes over the picture and plays in sync, or says why it can't (C-14.10).
  await host.getByRole("button", { name: "＋ Link" }).click();
  await host.getByPlaceholder("https://…").fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
  await host.locator(".dialog .actions .primary").click();
  const ytRow = host.locator(".side .list-item[data-kind=youtube]");
  await ytRow.waitFor();
  const ytName = (await ytRow.locator(".name").textContent())?.trim() ?? "";
  console.log(`     YouTube item named: ${ytName}`);
  await ytRow.getByTitle("Move up").click();
  await host.waitForFunction(() => document.querySelector(".side .list-item")?.getAttribute("data-kind") === "youtube", null, {
    timeout: 10_000,
  });
  await ytRow.getByTitle("Play now").click();
  const ytOutcome = await host
    .waitForFunction(
      () => {
        const box = document.querySelector(".yt-box");
        const playing =
          box &&
          !box.hidden &&
          box.querySelector("iframe") &&
          /Playing|In sync|Catching|Starting|Settling/.test(document.querySelector(".sync-readout")?.textContent ?? "");
        const explained = /YouTube|private|owner|couldn't be loaded/.test(document.querySelector(".overlay h3 + p")?.textContent ?? "");
        return playing ? "plays" : explained ? document.querySelector(".overlay h3 + p").textContent : null;
      },
      null,
      { timeout: 25_000 },
    )
    .then(
      (h) => h.jsonValue(),
      () => null,
    );
  check(!!ytOutcome, `a YouTube item plays in the web client, or says why it can't (${ytOutcome})`);
  if (ytOutcome === "plays") {
    // YouTube's own controls (its gear sets the quality): the player is rebuilt with them and keeps playing.
    await host.getByRole("button", { name: "YouTube's controls" }).click();
    const native = await host
      .waitForFunction(() => document.querySelector(".yt-box.native iframe")?.src?.includes("controls=1"), null, { timeout: 15_000 })
      .then(
        () => true,
        () => false,
      );
    check(native, "YouTube's own controls can be shown (for its quality menu)");
    await host.getByRole("button", { name: "YouTube's controls" }).click();
  }
  // Next moves on from it (anyone with playback.skip), back to the clip.
  await host.getByRole("button", { name: "Next item" }).click();
  const advanced = await host
    .waitForFunction(() => document.querySelector(".side .list-item.current")?.textContent?.includes("Test Clip"), null, {
      timeout: 15_000,
    })
    .then(
      () => true,
      () => false,
    );
  check(advanced, "Next moves on from a YouTube item to the clip");

  // Move down (C-13.7): the YouTube row goes back below the clip.
  await ytRow.getByTitle("Move down").click();
  const movedDown = await host
    .waitForFunction(() => document.querySelectorAll(".side .list-item")[1]?.getAttribute("data-kind") === "youtube", null, {
      timeout: 10_000,
    })
    .then(
      () => true,
      () => false,
    );
  check(movedDown, "Move down moves an item one place down");

  // Match my files (C-13.14): anyone can match their copies without adding them, and is told how many matched.
  await viewer.getByRole("tab", { name: /^Playlist/ }).click();
  const [mc] = await Promise.all([viewer.waitForEvent("filechooser"), viewer.getByRole("button", { name: "Match my files…" }).click()]);
  await mc.setFiles({ name: "my copy.webm", mimeType: "video/webm", buffer: video });
  const matchedText = await viewer
    .locator(".banner", { hasText: "Matched" })
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  check(/Matched 1 of 1 items/.test(matchedText ?? ""), `Match my files says how many matched (${matchedText})`);
  check((await viewer.locator(".side .list-item").count()) === 2, "matching adds nothing to the playlist");

  // A matched item can still be given a different copy (the owner's report, 2026-12-03).
  const myRow = viewer.locator(".side .list-item", { hasText: "Test Clip.webm" });
  const [rc] = await Promise.all([viewer.waitForEvent("filechooser"), myRow.getByRole("button", { name: "Change copy…" }).click()]);
  await rc.setFiles({ name: "another copy.webm", mimeType: "video/webm", buffer: video });
  const repicked = await myRow
    .getByText("another copy.webm")
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  check(!!repicked, `a matched item takes a different copy (${repicked ?? (await myRow.textContent())})`);

  // Formats (C-15.2, C-15.3): a file this browser can't play is named as such when it is offered, not at play time.
  // An MKV whose audio is DTS: the header is enough for the check.
  const ebml = (id, body) => Buffer.concat([Buffer.from(id), Buffer.from([0x80 | body.length]), body]);
  const track = (type, codec) => ebml([0xae], Buffer.concat([ebml([0x83], Buffer.from([type])), ebml([0x86], Buffer.from(codec))]));
  const dtsMkv = Buffer.concat([
    ebml([0x1a, 0x45, 0xdf, 0xa3], ebml([0x42, 0x82], Buffer.from("matroska"))),
    Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
    ebml([0x16, 0x54, 0xae, 0x6b], Buffer.concat([track(1, "V_MPEG4/ISO/AVC"), track(2, "A_DTS")])),
  ]);
  const [fc] = await Promise.all([viewer.waitForEvent("filechooser"), viewer.getByRole("button", { name: "Match my files…" }).click()]);
  await fc.setFiles({ name: "film.mkv", mimeType: "video/x-matroska", buffer: dtsMkv });
  const warning = await viewer
    .locator(".format-warning")
    .textContent({ timeout: 20_000 })
    .catch(() => null);
  check(/audio is DTS, which this browser can't decode/.test(warning ?? ""), `a file with DTS audio is named when offered (${warning})`);
  await viewer.locator(".format-warning").getByRole("button", { name: "Dismiss" }).click();
  check((await viewer.locator(".format-warning").count()) === 0, "the format warning can be dismissed");

  // Subtitles (C-17): the host loads an SRT and shares it; it shows over the host's picture, and the viewer picks the
  // shared file and sees it too.
  await host.getByRole("button", { name: "Subtitles", exact: true }).click();
  await host.locator(".subs-pop").getByLabel("Also share with viewers").check();
  const [sc] = await Promise.all([
    host.waitForEvent("filechooser"),
    host.locator(".subs-pop").getByRole("button", { name: "Load a file…" }).click(),
  ]);
  await sc.setFiles({
    name: "Test Clip.srt",
    mimeType: "text/plain",
    buffer: Buffer.from("1\n00:00:00,000 --> 00:59:00,000\nKino subtitle test\n"),
  });
  const hostSub = await host
    .locator(".subs-text", { hasText: "Kino subtitle test" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(hostSub, "a loaded SRT shows over the host's picture");
  await viewer.getByRole("button", { name: "Subtitles", exact: true }).click();
  const sharedChoice = viewer.locator(".subs-pop").getByLabel(/Shared by Host/);
  const viewerSub = await sharedChoice
    .waitFor({ timeout: 10_000 })
    .then(() => sharedChoice.check())
    .then(() => viewer.locator(".subs-text", { hasText: "Kino subtitle test" }).waitFor({ timeout: 10_000 }))
    .then(
      () => true,
      () => false,
    );
  check(viewerSub, "the viewer picks the shared subtitles and sees them");
  await host.locator(".subs-pop").getByRole("button", { name: "Close" }).click();
  await viewer.locator(".subs-pop").getByRole("button", { name: "Close" }).click();
  await host.getByRole("tab", { name: /^Viewers/ }).click();

  // Screen settings (C-5.11): the host renames and limits the screen; every client follows; viewers see them read-only.
  await host.getByRole("button", { name: "Screen settings", exact: true }).click();
  await host.locator(".dialog label.field", { hasText: "Name" }).locator("input").fill("Browser e2e renamed");
  await host.locator(".dialog label.field", { hasText: "Max viewers" }).locator("input").fill("5");
  await host.locator(".dialog").getByRole("button", { name: "Save" }).click();
  const renamed = await viewer
    .locator(".topbar .screen-name", { hasText: "Browser e2e renamed" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(renamed, "a renamed screen shows the new name for the viewer");
  await host.locator(".dialog").getByRole("button", { name: "Done" }).click();
  await viewer.getByRole("tab", { name: /^Viewers/ }).click(); // invite and the ready check are on the Viewers tab; settings on the top bar
  await viewer.getByRole("button", { name: "Screen settings", exact: true }).click();
  const readOnly = (await viewer.getByText("Only the host or someone with permission can change these.").count()) > 0;
  const nameEditable = await viewer.locator(".dialog label.field", { hasText: "Name" }).locator("input").isEditable();
  check(readOnly && !nameEditable, "viewers without permission see the settings read-only");
  await viewer.locator(".dialog").getByRole("button", { name: "Done" }).click();

  // Ready check (C-11.19): the host asks, the viewer sees the tally and answers, the result shows.
  await host.getByRole("tab", { name: /^Viewers/ }).click();
  await host.getByRole("button", { name: "Ready check" }).click();
  const prompt = await viewer
    .locator(".banner", { hasText: "asks: ready?" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  const tally = prompt ? await viewer.locator(".banner", { hasText: "asks: ready?" }).textContent() : "";
  check(prompt && /1 of 2 ready · \d+ s/.test(tally ?? ""), `viewer sees the prompt with a tally and countdown (${tally?.trim()})`);
  await viewer.locator(".banner").getByRole("button", { name: "Ready", exact: true }).click();
  const everyone = await host
    .locator(".banner", { hasText: "Everyone is ready" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(everyone, 'the result "Everyone is ready" shows when all have answered');

  // Invite (C-6.9, C-6.10, C-6.11): copy code and a sharing sentence; a new code needs confirming. Only screen.invite holders
  // see the code and get a new one.
  const features = (await (await fetch(`${theatre}/info`)).json()).features ?? [];
  const invitePermission = features.includes("invite.permission");
  check((await viewer.getByRole("button", { name: "Invite…" }).count()) === 0, "a viewer without screen.invite has no Invite button");
  const oldCode = (await host.locator(".topbar .screen-name").getAttribute("data-code")).trim();
  await host.getByRole("button", { name: "Invite…" }).click();
  const sentence = await host.locator(".dialog label.field", { hasText: "Message to share" }).locator("input").inputValue();
  check(
    sentence.includes(oldCode) && sentence.startsWith("Join my screen on Kino:"),
    "the invite panel has a sharing sentence with the code",
  );
  check((await host.getByRole("button", { name: "Copy code" }).count()) === 1, "the invite panel can copy the code");
  await host.getByRole("button", { name: "New code…" }).click();
  check((await host.getByText("The old code and links stop working").count()) === 1, "a new code asks for confirmation first");
  await host.locator(".dialog .actions").getByRole("button", { name: "New code", exact: true }).click();
  await host.waitForFunction((old) => (document.querySelector(".topbar .screen-name")?.getAttribute("data-code") ?? old) !== old, oldCode, {
    timeout: 10_000,
  });
  if (invitePermission) {
    await sleep(800);
    const viewerCode = (await viewer.locator(".topbar .screen-name").getAttribute("data-code")).trim();
    check(viewerCode === oldCode, "the new code isn't sent to a viewer without screen.invite");
  } else {
    const newCodeShown = await viewer
      .waitForFunction(
        (old) => (document.querySelector(".topbar .screen-name")?.getAttribute("data-code") ?? old).trim() !== old,
        oldCode,
        {
          timeout: 10_000,
        },
      )
      .then(
        () => true,
        () => false,
      );
    check(newCodeShown, "the new code reaches the viewer (theatre without invite.permission)");
  }
  const code2 = (await host.locator(".topbar .screen-name").getAttribute("data-code")).trim();
  const oldGone = (await fetch(`${theatre}/resolve/${oldCode}`)).status === 404;
  check(oldGone && code2 !== oldCode, `the old code stops working (${oldCode} → ${code2})`);
  await host.locator(".dialog").getByRole("button", { name: "Done" }).click();

  // Display name (C-3.2): the viewer changes it in the screen; the host sees it at once and chat says so.
  if (features.includes("name.set")) {
    await viewer.locator(".viewer", { hasText: "you" }).getByRole("button", { name: "Change name…" }).click();
    await viewer.locator(".dialog input").fill("Viewer Renamed");
    await viewer.locator(".dialog").getByRole("button", { name: "Save" }).click();
    const seen = await host
      .locator(".viewer", { hasText: "Viewer Renamed" })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(seen, "a name changed in the screen shows for the host at once");
    await host.getByRole("tab", { name: /^Chat/ }).click();
    const inChat = await host
      .getByText("Viewer is now called Viewer Renamed")
      .first()
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(inChat, 'chat says "Viewer is now called Viewer Renamed"');
    await host.getByRole("tab", { name: /^Viewers/ }).click();
    await viewer.locator(".viewer", { hasText: "you" }).getByRole("button", { name: "Change name…" }).click();
    await viewer.locator(".dialog input").fill("Viewer");
    await viewer.locator(".dialog").getByRole("button", { name: "Save" }).click();
    await host.locator(".viewer", { hasText: "Viewer Renamed" }).waitFor({ state: "detached", timeout: 10_000 });
  } else {
    check((await viewer.getByRole("button", { name: "Change name…" }).count()) === 0, "no in-screen rename on a theatre without name.set");
  }

  // People (step 4): the actions menu, roles, overrides, co-hosts and handing over the host role.
  const menuFor = async (page, name) => {
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    return page.locator(".menu");
  };
  await host.getByRole("tab", { name: /^Viewers/ }).click();
  check((await host.locator(".viewer", { hasText: "Viewer" }).locator(".device-icon").count()) === 1, "viewer rows show a device icon");
  check((await host.locator(".viewer .ping-good, .viewer .ping-fair, .viewer .ping-poor").count()) >= 1, "pings have colour bands");

  // Chat mute (C-9.1, C-18.7).
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Chat-mute" }).click();
  const mutedInput = await viewer
    .waitForFunction(
      () => document.querySelector("textarea[aria-label='Chat message']")?.placeholder === "You are muted in this screen.",
      null,
      { timeout: 10_000 },
    )
    .then(
      () => true,
      () => false,
    );
  check(mutedInput, 'a muted viewer\'s chat input says "You are muted in this screen."');
  const muteIcon = await host
    .locator(".viewer", { hasText: "Viewer" })
    .getByTitle("Chat-muted")
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(muteIcon, "the muted viewer shows the chat-muted icon");
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Unmute chat" }).click();
  const unmuted = await viewer
    .waitForFunction(() => !document.querySelector("textarea[aria-label='Chat message']")?.disabled, null, { timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(unmuted, "unmuting gives the input back");

  // A refused create shows on the roles page (C-8.5): the theatre is sent a role at the host's own rank.
  await host.getByRole("button", { name: "Roles", exact: true }).click();
  await host.evaluate(() => (window.__refuseRole = true));
  await host.getByRole("button", { name: "＋ New role" }).click();
  await host.locator(".dialog label.field", { hasText: "Name" }).locator("input").fill("Refused");
  await host.locator(".dialog").getByRole("button", { name: "Create" }).click();
  const refusal = await host
    .locator(".dialog .error-text")
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  await host.evaluate(() => (window.__refuseRole = false));
  check(
    /position must be|rank below your own/i.test(refusal ?? "") &&
      (await host.locator(".dialog .list-item", { hasText: "Refused" }).count()) === 0,
    `a role the theatre refuses says why on the roles page (${refusal})`,
  );
  // A new role with one permission, assigned from the menu (C-8.5.2, C-8.6).
  await host.getByRole("button", { name: "＋ New role" }).click();
  await host.locator(".dialog label.field", { hasText: "Name" }).locator("input").fill("DJ");
  await host.getByLabel("Add local files").check();
  await host.locator(".dialog").getByRole("button", { name: "Create" }).click();
  const listed = await host
    .locator(".dialog .list-item", { hasText: "DJ" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(listed, "a new role appears on the roles page");
  if (shots) await host.screenshot({ path: join(shots, "e2e-roles.png") });
  await host.locator(".dialog").getByRole("button", { name: "Done" }).click();
  await viewer.getByRole("tab", { name: /^Playlist/ }).click();
  check(await viewer.getByRole("button", { name: "＋ Files" }).isDisabled(), "a viewer can't add files by default");
  await (await menuFor(host, "Viewer")).getByRole("menuitemcheckbox", { name: "DJ" }).click();
  const canAdd = await viewer
    .getByRole("button", { name: "＋ Files" })
    .isEnabled({ timeout: 10_000 })
    .then(async (e) => e || (await sleep(1500), viewer.getByRole("button", { name: "＋ Files" }).isEnabled()));
  check(canAdd, "the assigned role's permission reaches the viewer (＋ Files enabled)");
  // The host's list updates on its own broadcast, which may come after the viewer's: wait for it.
  check(
    await host
      .locator(".viewer", { hasText: "Viewer" })
      .locator(".badge.role", { hasText: "DJ" })
      .first()
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      ),
    "the role shows on the viewer's row",
  );

  // A per-viewer override (C-8.7): deny chat.
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Permissions…" }).click();
  await host.locator(".dialog").getByLabel("Send messages").selectOption("deny");
  await host.locator(".dialog").getByRole("button", { name: "Save" }).click();
  await viewer.getByRole("tab", { name: /^Chat/ }).click();
  const denied = await viewer
    .waitForFunction(
      () => document.querySelector("textarea[aria-label='Chat message']")?.placeholder === "You can't chat in this screen.",
      null,
      { timeout: 10_000 },
    )
    .then(
      () => true,
      () => false,
    );
  check(denied, 'a Deny override takes chat away ("You can\'t chat in this screen.")');
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Permissions…" }).click();
  await host.locator(".dialog").getByLabel("Send messages").selectOption("inherit");
  await host.locator(".dialog").getByRole("button", { name: "Save" }).click();

  // Co-host, then hand the host role over and back (C-7.1, C-7.8).
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Make co-host" }).click();
  const co = await host
    .locator(".viewer", { hasText: "Viewer" })
    .locator(".badge", { hasText: "co-host #1" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(co, 'Make co-host shows "co-host #1"');
  if (invitePermission) {
    const gotCode = await viewer
      .waitForFunction((c) => document.querySelector(".topbar .screen-name")?.getAttribute("data-code") === c, code2, { timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(gotCode, "a new co-host gets the current code");
    await viewer.getByRole("tab", { name: /^Viewers/ }).click();
    const canShare = await viewer
      .getByRole("button", { name: "Invite…" })
      .waitFor({ timeout: 5000 })
      .then(
        () => true,
        () => false,
      );
    check(canShare, "and the Invite button");
  }
  if (shots) {
    await menuFor(host, "Viewer");
    await host.screenshot({ path: join(shots, "e2e-viewers.png") });
    await host.keyboard.press("Escape");
  }
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Make host…" }).click();
  check((await host.getByText("Make Viewer the host? You become co-host #1.").count()) === 1, "handing over asks first");
  await host.locator(".dialog").getByRole("button", { name: "Make host", exact: true }).click();
  await viewer.getByRole("tab", { name: /^Viewers/ }).click();
  const viewerIsHost = await viewer
    .locator(".viewer", { hasText: "you" })
    .locator(".badge.host", { hasText: "host" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(viewerIsHost, "the viewer is now the host");
  await (await menuFor(viewer, "Host")).getByRole("menuitem", { name: "Make host…" }).click();
  await viewer.locator(".dialog").getByRole("button", { name: "Make host", exact: true }).click();
  const hostBack = await host
    .locator(".viewer", { hasText: "you" })
    .locator(".badge.host", { hasText: "host" })
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(hostBack, "and hands it back");
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Remove co-host" }).click();
  await viewer.getByRole("tab", { name: /^Chat/ }).click();

  // Viewer leaves; host sees it.
  await viewer.getByRole("button", { name: "Leave" }).click();
  await viewer.locator(".lobby").waitFor();
  await host.waitForFunction(() => document.querySelectorAll(".side .list-item").length === 1, null, { timeout: 10_000 });
  check(true, "viewer left and the host's list updated");

  // Now playing in the lobby (C-4.8): off by default; the host turns it on in screen settings; the lobby card shows it.
  if (features.includes("lobby.nowPlaying")) {
    const card = viewer.locator(".screen-row", { hasText: "Browser e2e renamed" });
    await viewer.getByRole("button", { name: "Refresh" }).click();
    await card.waitFor({ timeout: 10_000 });
    check((await card.locator(".now-playing").count()) === 0, "the lobby shows no title until the host turns it on");
    await host.getByRole("button", { name: "Screen settings", exact: true }).click();
    await host.getByLabel("Show what's playing in the lobby (public screens only)").check();
    await host.locator(".dialog").getByRole("button", { name: "Save" }).click();
    await host.locator(".dialog").getByRole("button", { name: "Done" }).click();
    const title = ((await host.locator(".topbar .title").textContent()) ?? "").trim();
    let shown = "";
    for (let i = 0; i < 20 && !shown; i++) {
      await viewer.getByRole("button", { name: "Refresh" }).click();
      await sleep(500);
      shown = (
        (await card
          .locator(".now-playing")
          .textContent({ timeout: 1000 })
          .catch(() => "")) ?? ""
      ).trim();
    }
    check(shown === `Now playing: ${title}`, `the lobby card shows "${shown}"`);
  }

  // Pasting an invite link into the code box joins that screen (C-6.2).
  await viewer.getByLabel("Screen code or invite link").fill(`https://kino.sriharan.me/join#local/${code2.toLowerCase()}`);
  await viewer.getByRole("button", { name: "Join", exact: true }).click();
  const rejoined = await viewer
    .locator(".topbar")
    .waitFor({ timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
  check(rejoined, "a pasted invite link in the code box joins the screen");

  // Kick (C-9.2): back to the lobby with the reason; they can come back.
  await host.getByRole("tab", { name: /^Viewers/ }).click();
  await (await menuFor(host, "Viewer")).getByRole("menuitem", { name: "Kick" }).click();
  const kicked = await viewer
    .getByText("You were removed from the screen.")
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(kicked, 'a kicked viewer returns to the lobby with "You were removed from the screen."');
  await viewer.getByLabel("Screen code or invite link").fill(`local/${code2}`);
  await viewer.getByRole("button", { name: "Join", exact: true }).click();
  check(
    await viewer
      .locator(".topbar")
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      ),
    "a kicked viewer can rejoin",
  );

  // Ban (C-9.3), with a third browser: confirmed first, removed, and can't come back.
  const guest = await open("Guest");
  await guest.goto(`${app}/${q}#local/${code2}`);
  await guest.locator(".topbar").waitFor({ timeout: 15_000 });
  await (await menuFor(host, "Guest")).getByRole("menuitem", { name: "Ban…" }).click();
  check((await host.getByText("Ban Guest from this screen? They can't come back.").count()) === 1, "banning asks first");
  await host.locator(".dialog").getByRole("button", { name: "Ban", exact: true }).click();
  const banned = await guest
    .getByText("You are banned from this screen.")
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(banned, "a banned viewer is removed with the reason");
  await guest.getByLabel("Screen code or invite link").fill(`local/${code2}`);
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  const refused = await guest
    .getByText("You can't join this screen.")
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(refused, "and can't rejoin");

  // Add a folder (C-13.2): its top-level videos in natural order; subfolders and other files are left out.
  await host.getByRole("tab", { name: /^Playlist/ }).click();
  const folder = mkdtempSync(join(tmpdir(), "kino-e2e-"));
  try {
    const top = join(folder, "Season 1");
    mkdirSync(join(top, "Extras"), { recursive: true });
    for (const n of ["10 Ten.webm", "2 Two.webm", "1 One.webm", "Extras/Inner.webm"]) writeFileSync(join(top, n), video);
    writeFileSync(join(top, "notes.txt"), "not a video");
    const before = await host.locator(".side .list-item .name").allTextContents();
    const [fc] = await Promise.all([host.waitForEvent("filechooser"), host.getByRole("button", { name: "＋ Folder" }).click()]);
    await fc.setFiles(top);
    await host.waitForFunction((n) => document.querySelectorAll(".side .list-item").length >= n + 3, before.length, { timeout: 15_000 });
    await sleep(500);
    const added = (await host.locator(".side .list-item .name").allTextContents()).slice(before.length).map((t) => t.replace(/^▶ /, ""));
    check(
      added.join(",") === "1 One.webm,2 Two.webm,10 Ten.webm",
      `＋ Folder adds the folder's top-level videos in natural order (${added.join(", ")})`,
    );

    // Drag and drop (C-13.7): "10 Ten" dragged onto "1 One" takes its place.
    const rowOf = (name) => host.locator(".side .list-item", { hasText: name });
    await rowOf("10 Ten.webm").dragTo(rowOf("1 One.webm"));
    const dragged = await host
      .waitForFunction(
        () => {
          const names = [...document.querySelectorAll(".side .list-item .name")].map((e) => e.textContent.replace(/^▶ /, ""));
          return names.indexOf("10 Ten.webm") === names.indexOf("1 One.webm") - 1;
        },
        null,
        { timeout: 10_000 },
      )
      .then(
        () => true,
        () => false,
      );
    check(dragged, "dragging a playlist row onto another moves it there");

    // Open now… (C-13.10): one file plays at once, placed after the current item.
    const currentBefore = (await host.locator(".side .list-item.current .name").textContent()).replace(/^▶ /, "");
    const [oc] = await Promise.all([host.waitForEvent("filechooser"), host.getByRole("button", { name: "Open now…" }).click()]);
    await oc.setFiles({ name: "Opened Now.webm", mimeType: "video/webm", buffer: video });
    const openedNow = await host
      .waitForFunction(() => document.querySelector(".side .list-item.current")?.textContent?.includes("Opened Now.webm"), null, {
        timeout: 15_000,
      })
      .then(
        () => true,
        () => false,
      );
    const order = (await host.locator(".side .list-item .name").allTextContents()).map((t) => t.replace(/^▶ /, ""));
    check(
      openedNow && order.indexOf("Opened Now.webm") === order.indexOf(currentBefore) + 1,
      `Open now… plays a file at once, right after the item that was playing (${order.join(", ")})`,
    );
    // And a link, from the link dialog.
    await host.getByRole("button", { name: "＋ Link" }).click();
    await host.getByPlaceholder("https://…").fill(`${app}/opened-link.mp4`);
    await host.locator(".dialog").getByRole("button", { name: "Open now", exact: true }).click();
    const linkNow = await host
      .waitForFunction(() => document.querySelector(".side .list-item.current")?.textContent?.includes("opened-link.mp4"), null, {
        timeout: 15_000,
      })
      .then(
        () => true,
        () => false,
      );
    check(linkNow, "Open now in the link dialog plays the link at once");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  // The host closes the screen (C-5.13): it asks first; the viewer returns to the lobby with the reason.
  await host.getByRole("button", { name: "Screen settings", exact: true }).click();
  await host.getByRole("button", { name: "Close screen…" }).click();
  check((await host.getByText("Close the screen for everyone?").count()) === 1, "closing asks first");
  await host.getByRole("button", { name: "Close it" }).click();
  const told = await viewer
    .getByText("The host closed the screen.")
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  check(told, 'the viewer returns to the lobby with "The host closed the screen."');
  check((await fetch(`${theatre}/resolve/${code2}`)).status === 404, "a closed screen's code no longer resolves");

  // Watching alone (C-13.22): a file plays without a screen, resumes where it was left, and goes into a new screen.
  const solo = await open("Solo");
  await solo.goto(`${app}/${q}`);
  await solo.evaluate(() => localStorage.setItem("kino.resume", JSON.stringify({ "Solo Clip.webm|90": { pos: 30, at: Date.now() } })));
  await solo.getByRole("button", { name: "Play a link" }).click();
  await solo.getByRole("textbox", { name: "Link", exact: true }).fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  check((await solo.getByText("YouTube videos play only in a screen.").count()) === 1, "a YouTube link alone is refused, with the reason");
  await solo.getByRole("button", { name: "Cancel", exact: true }).click();
  const [soloChooser] = await Promise.all([
    solo.waitForEvent("filechooser"),
    solo.locator(".alone-line").getByRole("button", { name: "Open a file" }).click(),
  ]);
  await soloChooser.setFiles({ name: "Solo Clip.webm", mimeType: "video/webm", buffer: video });
  await solo.locator(".alone .topbar").waitFor({ timeout: 10_000 });
  const soloTop = (await solo.locator(".alone .topbar .top-left").textContent()) ?? "";
  check(/Solo Clip\.webm/.test(soloTop) && /Not in a screen/.test(soloTop), `alone: the file's name and "Not in a screen" (${soloTop})`);
  const resumed = await solo
    .locator(".toast")
    .filter({ hasText: "Resumed at" })
    .textContent({ timeout: 10_000 })
    .catch(() => null);
  check(resumed === "Resumed at 0:30 · Home restarts", `alone: the saved position is applied (${resumed})`);
  await sleep(1500);
  const soloAt = await solo.evaluate(() => ({
    t: document.querySelector("video").currentTime,
    paused: document.querySelector("video").paused,
  }));
  check(soloAt.t >= 29 && !soloAt.paused, `alone: playing from 0:30 (${soloAt.t.toFixed(2)} s, ${soloAt.paused ? "paused" : "playing"})`);
  await solo.locator("body").press("Home");
  await sleep(300);
  const restarted = await solo.evaluate(() => document.querySelector("video").currentTime);
  check(restarted < 3, `alone: Home restarts (${restarted.toFixed(2)} s)`);
  check(
    (await solo.getByRole("button", { name: "Next item" }).isDisabled()) &&
      (await solo.getByRole("button", { name: "Previous item" }).isDisabled()),
    "alone: previous and next are off",
  );
  check((await solo.getByRole("button", { name: "Open chat" }).count()) === 0, "alone: no chat or playlist");
  await solo.getByRole("button", { name: "Lobby", exact: true }).click();
  const aloneLine =
    (await solo
      .locator(".alone-line")
      .textContent({ timeout: 5000 })
      .catch(() => null)) ?? "";
  check(/Playing alone:\s*Solo Clip\.webm/.test(aloneLine), `back in the lobby, the file stays open (${aloneLine})`);
  await solo.getByRole("button", { name: /Create a screen/ }).click();
  await solo.getByPlaceholder("Movie night").fill("Alone e2e");
  await solo.locator(".dialog .actions .primary").click();
  await solo.locator(".topbar .screen-name").waitFor({ timeout: 15_000 });
  const carried = await solo
    .locator(".topbar .title")
    .filter({ hasText: "Solo Clip.webm" })
    .waitFor({ timeout: 15_000 })
    .then(
      () => true,
      () => false,
    );
  check(carried, "a new screen starts with the file that was playing alone");
  const playlistTab = (await solo.getByRole("tab", { name: /^Playlist/ }).textContent()) ?? "";
  check(/^Playlist\s*1$/.test(playlistTab.trim()), `as its first and only item (${playlistTab})`);
  await solo.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 15_000 });
  check(true, "and it is loaded as this viewer's copy");
  await solo.getByRole("button", { name: "Leave", exact: true }).click();

  // The Drive-like link alone: its server's file name on the top bar (not the link), and it plays in CORS mode.
  await solo.getByRole("button", { name: "Play a link" }).click();
  await solo.getByRole("textbox", { name: "Link", exact: true }).fill(driveLink("clip"));
  await solo.locator(".dialog").getByRole("button", { name: "Play", exact: true }).click();
  const soloLinkTitle = await solo
    .locator(".alone .topbar .title", { hasText: "Fake Drive Clip.webm" })
    .waitFor({ timeout: 20_000 })
    .then(
      () => true,
      () => false,
    );
  const soloLinkPlays = await solo
    .waitForFunction(
      () => {
        const v = document.querySelector("video");
        return v && v.currentTime > 1 && !v.paused ? v.crossOrigin : false;
      },
      null,
      { timeout: 20_000 },
    )
    .then(
      (h) => h.jsonValue(),
      () => null,
    );
  check(
    soloLinkTitle && soloLinkPlays === "anonymous",
    `alone: a Drive-like link is named from its server and plays in CORS mode (${soloLinkTitle}, ${soloLinkPlays})`,
  );

  // MKV rewrapped as MP4 (C-15.4) and its own subtitle track (C-17.4). The browser opens MKV itself, so the test turns
  // on the rewrap Firefox and Safari get (kino.remux); the file is H.264 + Opus from WebCodecs with a text track,
  // written by the test's Matroska writer.
  const mkvPage = await open("Mkv");
  await mkvPage.goto(`${app}/${q}`);
  const encoded = await mkvPage.evaluate(async () => {
    const W = 320,
      H = 180,
      FPS = 25,
      SECONDS = 10;
    const config = { codec: "avc1.42001f", width: W, height: H, bitrate: 300_000, framerate: FPS, avc: { format: "avc" } };
    const vs = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
    if (!vs.supported) return null;
    const b64 = (buf) => {
      const u = new Uint8Array(buf);
      let s = "";
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    const video = [];
    let avcC = null;
    const enc = new VideoEncoder({
      output: (c, m) => {
        if (m?.decoderConfig?.description && !avcC) avcC = b64(m.decoderConfig.description);
        const d = new Uint8Array(c.byteLength);
        c.copyTo(d);
        video.push({ t: c.timestamp, key: c.type === "key", d: b64(d) });
      },
      error: (e) => console.error(e),
    });
    enc.configure(config);
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d");
    for (let i = 0; i < FPS * SECONDS; i++) {
      g.fillStyle = `hsl(${(i * 7) % 360} 60% 35%)`;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      g.font = "bold 40px monospace";
      g.fillText((i / FPS).toFixed(2), 60, 100);
      const fr = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(fr, { keyFrame: i % FPS === 0 });
      fr.close();
      if (enc.encodeQueueSize > 30) await new Promise((r) => setTimeout(r, 0));
    }
    await enc.flush();
    const audio = [];
    const aenc = new AudioEncoder({
      output: (c) => {
        const d = new Uint8Array(c.byteLength);
        c.copyTo(d);
        audio.push({ t: c.timestamp, d: b64(d) });
      },
      error: (e) => console.error(e),
    });
    aenc.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 2, bitrate: 64_000 });
    const chunk = 4800; // 100 ms
    for (let at = 0; at < 48000 * SECONDS; at += chunk) {
      const pcm = new Float32Array(chunk * 2);
      for (let i = 0; i < chunk; i++) pcm[i] = pcm[chunk + i] = 0.2 * Math.sin((2 * Math.PI * 440 * (at + i)) / 48000);
      const data = new AudioData({
        format: "f32-planar",
        sampleRate: 48000,
        numberOfFrames: chunk,
        numberOfChannels: 2,
        timestamp: (at / 48000) * 1e6,
        data: pcm,
      });
      aenc.encode(data);
      data.close();
    }
    await aenc.flush();
    return { avcC, video, audio };
  });
  if (!encoded) console.log("     (skipped the MKV rewrap: this browser can't encode H.264)");
  else {
    const { writeMkv } = await import("./mkv-writer.mjs");
    const fromB64 = (s) => new Uint8Array(Buffer.from(s, "base64"));
    const opusHead = new Uint8Array([...Buffer.from("OpusHead"), 1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0]);
    const clusters = [];
    for (let sec = 0; sec < 10; sec++) {
      const inSec = (t) => t >= sec * 1e6 && t < (sec + 1) * 1e6;
      const blocks = [];
      for (const v of encoded.video.filter((x) => inSec(x.t)))
        blocks.push({ track: 1, rel: Math.round(v.t / 1000) - sec * 1000, key: v.key, data: fromB64(v.d) });
      for (const a of encoded.audio.filter((x) => inSec(x.t)))
        blocks.push({ track: 2, rel: Math.round(a.t / 1000) - sec * 1000, key: true, data: fromB64(a.d) });
      if (sec === 1) blocks.push({ track: 3, rel: 0, group: { duration: 3000 }, data: new TextEncoder().encode("Embedded line one") });
      if (sec === 5) blocks.push({ track: 3, rel: 0, group: { duration: 4000 }, data: new TextEncoder().encode("Embedded line two") });
      clusters.push({ time: sec * 1000, blocks });
    }
    const mkv = writeMkv({
      duration: 10_000,
      cues: true,
      editions: [
        {
          isDefault: true,
          chapters: [
            { ms: 0, title: "Start" },
            { ms: 4000, title: "Middle" },
          ],
        },
      ],
      tracks: [
        {
          number: 1,
          type: 1,
          codec: "V_MPEG4/ISO/AVC",
          private: fromB64(encoded.avcC),
          width: 320,
          height: 180,
          defaultDuration: 40_000_000,
        },
        { number: 2, type: 2, codec: "A_OPUS", private: opusHead, rate: 48000, channels: 2 },
        { number: 3, type: 17, codec: "S_TEXT/UTF8", language: "eng" },
      ],
      clusters,
    });
    await mkvPage.evaluate(() => localStorage.setItem("kino.remux", "always"));
    const [mc2] = await Promise.all([
      mkvPage.waitForEvent("filechooser"),
      mkvPage.locator(".alone-line").getByRole("button", { name: "Open a file" }).click(),
    ]);
    await mc2.setFiles({ name: "Remux Clip.mkv", mimeType: "video/x-matroska", buffer: Buffer.from(mkv) });
    const remuxPlays = await mkvPage
      .waitForFunction(
        () => {
          const v = document.querySelector("video");
          return v?.dataset.remux === "mp4" && v.currentTime > 1.5 && !v.paused ? v.currentTime : false;
        },
        null,
        { timeout: 20_000 },
      )
      .then(
        (h) => h.jsonValue(),
        () => null,
      );
    const info = await mkvPage.evaluate(() => {
      const v = document.querySelector("video");
      return { remux: v.dataset.remux ?? null, t: v.currentTime, d: v.duration, w: v.videoWidth, err: v.error?.code ?? null };
    });
    check(!!remuxPlays && info.w === 320, `an MKV is rewrapped as MP4 and plays (${JSON.stringify(info)})`);
    check(Math.abs(info.d - 10) < 0.1, `with the length from its header (${info.d} s)`);
    // The file's own text track is on (its default flag), read from the file, and shows.
    const firstLine = await mkvPage
      .locator(".subs-text", { hasText: "Embedded line one" })
      .waitFor({ timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    check(firstLine, "the file's own subtitle track shows (In the file)");
    // Its chapters (C-12.12): one mark (the one at 0 s isn't drawn), and the preview names the chapter.
    const marks = await mkvPage.locator(".chapter-mark").count();
    const bar = await mkvPage.locator(".controls .seek").boundingBox();
    await mkvPage.mouse.move(bar.x + bar.width * 0.6, bar.y + bar.height / 2);
    const named = await mkvPage
      .locator(".seek-preview")
      .textContent({ timeout: 3000 })
      .catch(() => null);
    await mkvPage.mouse.move(bar.x + bar.width * 0.6, bar.y - 150);
    check(
      marks === 1 && /· Middle$/.test(named ?? ""),
      `its chapters are marked on the seek bar and named in the preview (${marks}, ${named})`,
    );
    // A seek outside what is buffered reads on from the nearest cue.
    await mkvPage.evaluate(() => (document.querySelector("video").currentTime = 7));
    const seeked = await mkvPage
      .waitForFunction(
        () => {
          const v = document.querySelector("video");
          return !v.seeking && v.currentTime >= 7.3 && !v.paused;
        },
        null,
        { timeout: 15_000 },
      )
      .then(
        () => true,
        () => false,
      );
    const secondLine =
      (await mkvPage
        .locator(".subs-text")
        .textContent()
        .catch(() => null)) ?? "";
    check(
      seeked && /Embedded line two/.test(secondLine),
      `a seek in the rewrapped file plays on from there, with its subtitles (${secondLine})`,
    );
    await mkvPage.getByRole("button", { name: /^Subtitles/ }).click();
    const inFile = mkvPage.locator(".subs-pop").getByLabel("In the file: English");
    check((await inFile.count()) === 1 && (await inFile.isChecked()), "the Subtitles panel lists it as In the file: English, chosen");
    await mkvPage.locator(".subs-pop").getByLabel("Off").check();
    await sleep(400);
    check((await mkvPage.locator(".subs-text").count()) === 0, "and Off turns it off");

    // The same MKV as a Drive-like link: read in byte ranges and rewrapped too (C-15.4), named from its server.
    driveFiles.set("mkv", { bytes: Buffer.from(mkv), name: "Remux Link.mkv" });
    await mkvPage.getByRole("button", { name: "Lobby", exact: true }).click();
    await mkvPage.locator(".alone-line").getByRole("button", { name: "Close", exact: true }).click();
    await mkvPage.getByRole("button", { name: "Play a link" }).click();
    await mkvPage.getByRole("textbox", { name: "Link", exact: true }).fill(driveLink("mkv"));
    await mkvPage.locator(".dialog").getByRole("button", { name: "Play", exact: true }).click();
    const linkRemux = await mkvPage
      .waitForFunction(
        () => {
          const v = document.querySelector("video");
          return v?.dataset.remux === "mp4" && v.currentTime > 1.5 && !v.paused
            ? { t: v.currentTime, d: v.duration, w: v.videoWidth, title: document.querySelector(".alone .topbar .title")?.textContent }
            : false;
        },
        null,
        { timeout: 25_000 },
      )
      .then(
        (h) => h.jsonValue(),
        () => null,
      );
    check(
      !!linkRemux && linkRemux.w === 320 && Math.abs(linkRemux.d - 10) < 0.1 && linkRemux.title === "Remux Link.mkv",
      `an MKV link is read in byte ranges, rewrapped as MP4 and plays (${JSON.stringify(linkRemux)})`,
    );
  }
} catch (e) {
  annotate(`stopped: ${e?.message ?? e}`);
  throw e;
} finally {
  await browser.close();
  drive.close();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
