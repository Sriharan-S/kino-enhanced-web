# Kino for the web

The browser client for [Kino Enhanced](https://github.com/Sriharan-S/kino-enhanced): join a screen and watch in sync
without installing anything. Everyone plays their own copy of the video; Kino only keeps playback in step. Video never
leaves your device.

**Open it: <https://app.kino.sriharan.me>**

Web and Windows viewers can share a screen: it's the same protocol, theatres and sync engine.

## Status

Early but working. The full checklist, the gaps against the Windows app and the order of work are in
**[`ROADMAP.md`](ROADMAP.md)**, which follows the
[master roadmap](https://github.com/Sriharan-S/kino-enhanced/blob/main/ROADMAP.md). Done:

- Theatre list (live, cached or bundled), parallel probes and the unified lobby with search, filters and sort
- Create screens (public or private, hidden, max viewers, automatic or chosen theatre); join by lobby, code or invite link
- Clock sync, smooth rate correction and the sync engine: a line-for-line port of the Windows engine, with the same tests
- HTML5 player: local files (picker or drag and drop) and direct links; reconnect after network drops
- Playlist with duration-then-name matching to your own copies and a mismatch warning
- Viewers list with live sync statuses; hold ("wait for everyone") and ready checks; keyboard shortcuts

Next: YouTube, chat and GIFs, roles and moderation, screen settings, subtitles, picture and sound options, and formats
browsers can't play natively (MKV with AC-3/DTS audio and similar).

Browser support: current Chrome, Edge, Firefox and Safari. What plays depends on the browser's codecs: MP4 (H.264/AAC)
and WebM play everywhere. For MKV and other formats, use Chrome or Edge, or [Kino for Windows](https://kino.sriharan.me/download).

## Develop

Requires Node.js 22 or later.

```sh
npm ci
npm run dev        # http://localhost:5173
npm run check      # typecheck, formatting, unit tests
```

Point the app at a local theatre (from the main repo: `cd theatre && npx wrangler dev`) with
`http://localhost:5173/?theatre=http://127.0.0.1:8787`. Add `&profile=b` to join as a second viewer from another tab.

### Tests

| Command | What |
| --- | --- |
| `npm test` | Unit tests: sync engine, rate controller, clock sync, status reporter, matching, invites, lobby, directory (ported from the Windows tests) |
| `KINO_THEATRE=http://127.0.0.1:8787 npm test` | Also runs the live tests: real sessions against a theatre (sync through play/seek/pause, passwords, closing) |
| `node scripts/e2e.mjs [app] [theatre]` | Browser test: two headless browsers (system Edge or Chrome) in one screen playing a generated video |

### Deploy

Production is deployed by Cloudflare from this repository: every push to `main` builds and deploys the `kino-web`
static-assets Worker (free; requests for static files are unlimited) through Workers Builds. Nobody deploys by hand;
`npm run deploy` is kept only for an emergency while Cloudflare's builds are down. After a push, `/version.json` on
<https://app.kino.sriharan.me> shows the deployed commit.

Workers Builds runs `npm run check && npm run build` (typecheck, lint, format, unit tests, build; a failure stops the
deploy) and then `npx wrangler deploy`. Node is pinned by `.node-version` (24, as in CI). The commit in About and
`/version.json` comes from `WORKERS_CI_COMMIT_SHA` there. The GitHub Actions CI (live theatre and browser tests)
runs on the same push but doesn't hold the deploy back: keep `main` green.

Setting it up (once, in the Cloudflare dashboard):

1. **Workers & Pages**, open **kino-web**, then **Settings**, **Build** (or **Builds**), **Connect**.
2. Pick GitHub, install and authorise the Cloudflare app for the account that owns this repository (it can be limited
   to this one repository), and choose **kino-enhanced-web**.
3. Build settings:

   | Field | Value |
   | --- | --- |
   | Git branch | `main` |
   | Build command | `npm run check && npm run build` |
   | Deploy command | `npx wrangler deploy` (the default) |
   | Non-production branch builds | off (or, if kept, the preview command `npx wrangler versions upload`, which never goes live) |
   | Root directory | empty (the repository root) |
   | API token | let Cloudflare create one |
   | Build variables | none |

   The Worker's name must stay `kino-web`, as in `wrangler.jsonc`, or the build fails.
   Its address, `app.kino.sriharan.me`, is a custom domain declared in `wrangler.jsonc` (`routes`): a deploy
   attaches it, and Cloudflare makes the DNS record and the certificate. Don't add a DNS record for it by hand.
4. Save, then **Retry build** (or push to `main`) and check `/version.json`.
5. GIF search: **kino-web**, **Settings**, **Variables and Secrets**, **Add**, type **Secret**, name `GIPHY_API_KEY`,
   value Kino's GIPHY key. It is used only by the Worker's `/api/gifs` (the browser never sees it) and is kept across
   deploys. Without it, GIF search says it isn't available. For CI's browser test, add the same key as the repository
   secret `GIPHY_API_KEY` (Settings, Secrets and variables, Actions).

Static files are served without running any code; only `/api/*` runs the Worker script (`worker/`, `run_worker_first`
in `wrangler.jsonc`), which counts toward Workers' free daily requests.

## Layout

| Path | What |
| --- | --- |
| `src/core/` | No UI: protocol types, sync engine, theatre network, identity, session, matching |
| `src/player/` | The `<video>` adapter and which file plays for the current item |
| `src/ui/` | React components: lobby, screen view |
| `worker/` | The Worker script for `/api/*`: GIF search with the `GIPHY_API_KEY` secret |
| `test/` | Vitest tests and the simulated player |

## Privacy

The web client stores your display name, a random device secret (for per-screen tokens) and the last theatre list in
your browser's local storage. File names and lengths of the files you add are shared with the screen; the files are not.

## Licence

[GNU GPL v3.0 or later](LICENSE). The player icons are [Fluent System Icons](https://github.com/microsoft/fluentui-system-icons)
(MIT), generated into `src/ui/icons.generated.ts` by `scripts/make-icons.mjs`.
