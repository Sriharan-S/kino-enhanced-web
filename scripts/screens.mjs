// Screenshots of every web screen, for the design audit and before/after comparisons (roadmap C-23.1.1, C-23.11).
//   node scripts/screens.mjs [appUrl] [theatreUrl] [outDir]
// Headless; a host and a viewer in one screen on a live theatre, playing a generated clip. Each shot is taken at
// desktop (1440×900) and phone (390×844) sizes, in dark and light. A step that can't be reached is skipped and listed.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const app = process.argv[2] ?? "http://localhost:4173";
const theatre = process.argv[3] ?? "https://kino-aurora.srie.workers.dev";
const out = process.argv[4] ?? "screens";
mkdirSync(out, { recursive: true });
const channel = process.env.KINO_BROWSER === "chrome" ? "chrome" : "msedge";
const muxer = readFileSync(new URL("../node_modules/webm-muxer/build/webm-muxer.js", import.meta.url), "utf8");
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const skipped = [];

const browser = await chromium.launch({ channel, headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const open = async (name, size, scheme) => {
  const ctx = await browser.newContext({ viewport: SIZES[size], colorScheme: scheme, bypassCSP: true, deviceScaleFactor: 1 });
  await ctx.addInitScript((n) => {
    try {
      localStorage.setItem("kino.name", n);
    } catch {
      /* not our frame */
    }
  }, name);
  return ctx.newPage();
};
async function clip(page) {
  await page.addScriptTag({ content: muxer });
  const b64 = await page.evaluate(async () => {
    const W = 640,
      H = 360,
      FPS = 25,
      SECONDS = 60;
    const { Muxer, ArrayBufferTarget } = window.WebMMuxer;
    const target = new ArrayBufferTarget();
    const mux = new Muxer({ target, video: { codec: "V_VP8", width: W, height: H, frameRate: FPS } });
    const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (e) => console.error(e) });
    enc.configure({ codec: "vp8", width: W, height: H, bitrate: 300_000, framerate: FPS });
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d");
    for (let i = 0; i < FPS * SECONDS; i++) {
      const grad = g.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, `hsl(${(200 + i) % 360} 50% 25%)`);
      grad.addColorStop(1, `hsl(${(280 + i) % 360} 50% 15%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#fff";
      g.font = "bold 56px sans-serif";
      g.fillText((i / FPS).toFixed(1), 60, 200);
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
  return Buffer.from(b64, "base64");
}
const shoot = async (page, name) => {
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log(`shot ${name}`);
};
const step = async (label, fn) => {
  try {
    await fn();
  } catch (e) {
    skipped.push(`${label}: ${e.message.split("\n")[0]}`);
  }
};
const q = `?theatre=${encodeURIComponent(theatre)}`;

try {
  for (const scheme of ["dark", "light"]) {
    for (const size of Object.keys(SIZES)) {
      if (scheme === "light" && size === "phone") continue; // light at desktop size is enough for the audit
      const tag = `${size}-${scheme}`;
      const host = await open("Host", size, scheme);
      await host.goto(`${app}/${q}`);
      await host.waitForTimeout(1500);
      const video = await clip(host);
      await shoot(host, `01-lobby-${tag}`);
      await step("about", async () => {
        await host.getByRole("button", { name: "About", exact: true }).click();
        await shoot(host, `02-about-${tag}`);
        await host.getByRole("button", { name: "Close", exact: true }).click();
      });
      await step("create dialog", async () => {
        await host.getByRole("button", { name: /Create a screen/ }).click();
        await host.getByPlaceholder("Movie night").fill("Design audit");
        await shoot(host, `03-create-${tag}`);
        await host.locator(".dialog .actions .primary").click();
        await host.locator(".topbar").waitFor({ timeout: 30_000 });
      });
      await shoot(host, `04-screen-empty-${tag}`);
      const code = (await host.locator(".topbar .screen-name").getAttribute("data-code"))?.trim();
      await step("open file", async () => {
        const [fc] = await Promise.all([
          host.waitForEvent("filechooser"),
          host.getByRole("button", { name: "Open files…" }).first().click(),
        ]);
        await fc.setFiles({ name: "Design Audit Clip.webm", mimeType: "video/webm", buffer: video });
        await host.waitForFunction(() => document.querySelector("video")?.readyState >= 1, null, { timeout: 20_000 });
      });
      const viewer = await open("Viewer", "desktop", scheme);
      await step("viewer joins", async () => {
        await viewer.goto(`${app}/${q}#local/${code}`);
        await viewer.getByText("Choose your copy").waitFor({ timeout: 20_000 });
        await shoot(viewer, `05-viewer-choose-copy-desktop-${scheme}`);
        const [vc] = await Promise.all([viewer.waitForEvent("filechooser"), viewer.getByRole("button", { name: "Choose file…" }).click()]);
        await vc.setFiles({ name: "Design Audit Clip.webm", mimeType: "video/webm", buffer: video });
      });
      await step("play", async () => {
        await host.locator("body").press(" ");
        await host.waitForTimeout(3000);
      });
      await shoot(host, `06-screen-viewers-${tag}`);
      await step("playlist tab", async () => {
        await host.getByRole("button", { name: /^Playlist/ }).click();
        await shoot(host, `07-screen-playlist-${tag}`);
      });
      await step("chat tab", async () => {
        await host.getByRole("button", { name: /^Chat/ }).click();
        await host
          .getByPlaceholder(/message/i)
          .first()
          .fill("Hello from the design audit");
        await host.keyboard.press("Enter");
        await shoot(host, `08-screen-chat-${tag}`);
      });
      await step("picture and sound", async () => {
        await host
          .getByTitle(/Picture and sound/)
          .first()
          .click();
        await shoot(host, `09-picture-sound-${tag}`);
        await host.keyboard.press("Escape");
      });
      await step("subtitles", async () => {
        await host.getByRole("button", { name: "Subtitles", exact: true }).click();
        await shoot(host, `10-subtitles-${tag}`);
        await host.keyboard.press("Escape");
      });
      await step("screen settings", async () => {
        await host.getByRole("button", { name: /^Viewers/ }).click();
        await host.getByRole("button", { name: "Screen settings", exact: true }).click();
        await shoot(host, `11-screen-settings-${tag}`);
        await host.keyboard.press("Escape");
      });
      await step("invite", async () => {
        await host.getByRole("button", { name: /^Viewers/ }).click();
        await host.getByRole("button", { name: "Invite…" }).click();
        await shoot(host, `12-invite-${tag}`);
        await host.keyboard.press("Escape");
      });
      await step("roles", async () => {
        await host.getByRole("button", { name: /^Viewers/ }).click();
        await host.getByRole("button", { name: /Roles/ }).first().click();
        await shoot(host, `13-roles-${tag}`);
        await host.keyboard.press("Escape");
      });
      await step("ready check", async () => {
        await host.getByRole("button", { name: /^Viewers/ }).click();
        await host.getByRole("button", { name: "Ready check" }).click();
        await host.waitForTimeout(800);
        await shoot(viewer, `14-ready-check-viewer-desktop-${scheme}`);
      });
      await step("fullscreen controls", async () => {
        await host.getByRole("button", { name: /^Viewers/ }).click();
        await host.mouse.move(400, 300);
        await shoot(host, `15-player-controls-${tag}`);
      });
      await host.context().close();
      await viewer.context().close();
    }
  }
} finally {
  await browser.close();
}
if (skipped.length) console.log(`skipped:\n  ${skipped.join("\n  ")}`);
