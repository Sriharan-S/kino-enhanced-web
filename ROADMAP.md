# Kino for the web roadmap

The web checklist for [Kino Enhanced](https://github.com/Sriharan-S/kino-enhanced). It follows the
**[master roadmap](https://github.com/Sriharan-S/kino-enhanced/blob/main/ROADMAP.md)**, which holds every common task's description and acceptance criteria; this file adds where
each one lives in this repo, what tests cover it, the web-only work, and the plan for catching up with Windows.

- Spec: [wiki docs](https://github.com/Sriharan-S/kino-enhanced/wiki/docs) (cited as §n; the web client is §21.1).
- Live: <https://app.kino.sriharan.me>.
- This file replaces section 18 of the old main README checklist; the mapping is at the end.

## How to use this roadmap

- **IDs.** `WEB-x.y` is the web side of common task `C-x.y` (same numbers). `WEB-x.Pn` is **platform-only**: web
  work with no common task (the Common column says "Platform-only", or names the common task it serves). IDs are never
  renumbered or reused.
- **Status.** ✅ done · 🟨 partial · ⬜ not started · ⏸ on hold · — not on this platform (by decision). A row is ✅ only when it meets the master roadmap's
  [definition of done](https://github.com/Sriharan-S/kino-enhanced/blob/main/ROADMAP.md#definition-of-done): implemented, covered by automated tests (or "UI: manual" for purely
  presentational criteria until WEB-21.5 adds UI tests), and verified by hand in a real browser.
- **Updating.** Change a status only after looking at the code and tests. Change the same row's Web column in the
  master roadmap in the same piece of work; for common tasks the master is the authority. The tables below were
  generated from the master on the audit date, so they match it.
- **Where.** Paths are relative to `src/` unless they start with `test/`, `scripts/` or `public/`; `file.ts:12` is
  a line at the audit commit. "API only" means `core/session.ts` or `core/net.ts` can do it but no UI calls it.
- **Tests.** "unit" is Vitest in `test/`; "live" is `test/live.test.ts` against a theatre (`KINO_THEATRE`); "e2e" is
  `scripts/e2e.mjs` (two headless Chrome profiles); "UI: manual" means checked by hand only.

Rows: ✅ 231 · 🟨 23 · ⬜ 48 · ⏸ 3 · — 1 (every row below, platform-only items and the design phase included).

Audited on 2026-11-25 at commit `298c94b`.
Statuses synced with the master roadmap on 2026-12-13 (rows added for tasks the master gained since).

## Gap audit

The web build was checked against every spec section and every feature of the Windows app, UI included (not only
`session.ts`). Known before the audit:

| Gap | Rows |
|---|---|
| YouTube doesn't play (`player/controller.ts` says "Use Kino for Windows") | WEB-14.5 to WEB-14.10, WEB-14.P1 |
| No chat, GIF or reaction UI (reactions only appear as toasts) | WEB-18.1 to WEB-18.7 |
| No roles or permissions UI | WEB-8.2, WEB-8.5 to WEB-8.7 |
| No moderation UI (mute, kick, ban, overrides) | WEB-9.1 to WEB-9.4, WEB-8.7 |
| No co-host management or host transfer | WEB-7.1, WEB-7.2, WEB-7.8 |
| No close-screen action | WEB-5.13.1 |
| Screen settings: only auto-advance | WEB-5.11.1 to WEB-5.11.5, WEB-5.11.7 |
| No button to start a ready check | WEB-11.19.1 |
| No buffering-policy setting | WEB-5.11.7 |
| No subtitles (the upload and download APIs exist, unused) | WEB-17.x, WEB-17.P1 |
| No personal offset control (the engine supports it) | WEB-11.20 |
| No zoom, aspect or fit options | WEB-16.1 to WEB-16.3 |
| Volume and preferences not remembered | WEB-16.6 |
| Playlist reorder is "Move up" only | WEB-13.7 |
| No "Match my files" or folder matching | WEB-13.2, WEB-13.14, WEB-13.P1 |

Found in this audit:

| # | Gap | Rows |
|---|---|---|
| 1 | **A web viewer blocks every YouTube item.** The theatre leaves a YouTube item only when every connected viewer has sent `item.ended`; the web client can't play YouTube and never sends it, so the screen sits at the end until someone presses Next. | WEB-14.8 |
| 2 | URL items are added with `duration: null`, so the theatre never ends them and auto-advance stops after a link (Windows has the same gap). | WEB-14.3 |
| 3 | Ready check: besides the missing start button, there is no live tally, no countdown and no result (the result is posted only to chat). | WEB-11.19.3 to WEB-11.19.5 |
| 4 | System messages (joins, leaves, now playing, handover, kicks, subtitle shares, hold and ready results) are received but never shown; chat history is stored in the session and never shown. | WEB-18.2, WEB-18.6 |
| 5 | Away co-hosts aren't listed (the `cohosts` message is ignored by the UI). | WEB-7.3 |
| 6 | Acting-host takeover works in the engine but has no automated test. | WEB-7.4 |
| 7 | Your own RTT isn't shown anywhere; others' RTT has no colour bands; devices are words, not icons. | WEB-10.5, WEB-10.6, WEB-10.3 |
| 8 | Unreachable or protocol-incompatible theatres can still be chosen in Create, with no "needs a newer Kino" hint. | WEB-4.3, WEB-4.4 |
| 9 | The manual Refresh doesn't re-measure pings; `/info` and `/lobby` time out after 5 s instead of 3 s; probing and choosing the fastest theatre have no tests. | WEB-4.10, WEB-4.11, WEB-4.2 |
| 10 | The code box takes 6 characters only, so a pasted invite link can't be used there. | WEB-6.2 |
| 11 | The invite panel has no "Copy code", and "New code" acts without confirmation. | WEB-6.9, WEB-6.10 |
| 12 | The display name can be changed only in the lobby, and applies on the next join. | WEB-3.2 |
| 13 | After a reconnect the clock re-syncs with 3 samples, not the 8-sample burst; the reconnect loop has no automated test. | WEB-3.7 |
| 14 | No immediate re-sync on an RTT jump (Windows has the same gap). | WEB-11.4 |
| 15 | The engine ticks on `setInterval`, which browsers throttle in background tabs (to once a second, and in Chrome to once a minute for silent tabs after 5 minutes), so a muted background tab drifts. | WEB-11.23, WEB-11.P1 |
| 16 | The seek bar has no hover preview time. | WEB-12.4 |
| 17 | Shortcuts ↑/↓ (volume), N/P (next, previous) and Home (restart) are missing. | WEB-12.7 |
| 18 | No audio track selection. | WEB-12.5, WEB-12.P4 |
| 19 | Hardware media keys act on the `<video>` directly, so the engine immediately undoes them; there is no Media Session integration. | WEB-12.10 |
| 20 | No Screen Wake Lock, so a phone or laptop may dim or sleep mid-film. | WEB-12.11 |
| 21 | "Open now" works only when nothing is playing; otherwise files and links are appended. | WEB-13.10 |
| 22 | No resume positions and no playback outside a screen. Since fixed: positions are saved and offered in a screen, and a file or link plays alone with resume (2026-12-04). | WEB-13.21, WEB-13.22 |
| 23 | YouTube items are named "YouTube {id}" instead of their title. | WEB-14.9 |
| 24 | Playback errors say "format or codec not supported" without naming the codec, and there is no check when a file is added. | WEB-15.2, WEB-15.3 |
| 25 | No volume boost above 100% (owner decision, 2026-12-04: the web won't have one). | WEB-16.5 |
| 26 | The Content-Security-Policy allows the YouTube frame but its `script-src 'self'` blocks the IFrame API script, so YouTube work must change it. | WEB-14.P1, WEB-20.P2 |
| 27 | No contract test reads `protocol/examples`. | WEB-2.3 |
| 28 | No linter, although the old checklist (18.1) said "lint". | WEB-0.7, WEB-0.P1 |
| 29 | Deploys ran by hand (`npm run deploy`). From 2026-12-07 Cloudflare Workers Builds deploys every push to `main` (set up in the dashboard, steps in the README); until it is connected and a build seen, "deployed from main" isn't confirmed. | WEB-20.2 |
| 30 | No new-version prompt, no About or version display, no changelog. | WEB-20.4, WEB-20.7, WEB-0.11 |
| 31 | The browser test runs on Chrome only (README claims Chrome, Edge, Firefox and Safari). | WEB-21.4, WEB-21.P1, WEB-20.P5 |
| 32 | After `pagehide` the session is disposed; if the browser restores the page from its back/forward cache, it shows a dead screen. | WEB-5.P1 |
| 33 | If storage is blocked (some private modes), a new device secret is made on every load, so a host loses the screen on reload, silently. | WEB-3.P2 |
| 34 | A second tab of the same profile silently replaces the first (the first is told only afterwards). | WEB-3.P1 |
| 35 | Phone browsers aren't designed for: on iOS Safari `volume` is read-only and only the `<video>` element can go fullscreen; one breakpoint at 820 px. | WEB-12.P2, WEB-12.8 |
| 36 | Files must be chosen again after every reload (object URLs), with no explanation. | WEB-13.P2 |

Shared gaps that need theatre or spec work first (C-3.2 rename, C-4.8 now playing, C-6.11 who sees the code) are in the
tables too.

## Open bug reports

Reported from hand checks and not yet explained. Each stays here until it's reproduced and fixed, or shown not to be a
bug.

| Reported | What happened | Status |
|---|---|---|
| 2026-11-26 | A web host playing a local MP4, with a Windows viewer and web viewers (Chrome on a PC and on Android) on other devices: the Windows viewer kept flipping between play and pause, and the web viewers jumped to 0:00 and back about every second. | Not reproduced: web host + Windows viewer + web viewer with an H.264/AAC MP4, a Windows host + web viewer, and a muted, minimised web host all stayed in sync. Next: a diagnostics file (WEB-19.8) from the host and a web viewer, and a Windows `--synclog`, from a session where it happens. Fixed on the way: a double-click on the picture sent play and pause, and Space on a focused button could toggle twice (WEB-12.7). 2026-12-02: still seen, and only across platforms (a web host's Windows viewers, a Windows host's web viewers). Since then: one timeline (nobody re-anchors, a hold isn't re-entered for 10 s), and both apps save a diagnostics log that marks jumps the player made by itself (`JUMP`). Not reproduced on one PC; waiting for a log from each device. |


**2026-12-01, fix:** the owner saw it again, on Windows too. Cause: the host's app re-anchored the shared timeline to its
own player's position whenever it drifted by 0.25 s, so a glitch on the host's device (a reload at 0:00, a stall, a
background tab) jumped everyone, and back again on the next re-anchor. Now the theatre ignores `reanchor` and every
player, the host's too, follows one timeline (speed for small drift, a seek over 3 s), WEB-11.15. Also: no new
buffering hold for 10 s after one ends (the pause/play loop), and on Windows the seek bar no longer seeks when it loses
the pointer without a drag. Waiting for the owner to confirm on their devices.
## Order of work for the web

Each step is shippable on its own; the cross-platform test (WEB-21.7) runs after step 10.

1. **Stop harming others' screens:** WEB-14.8 (until YouTube plays, send `item.ended` at once and tell the viewer),
   WEB-12.10 (media keys), WEB-11.P1 (background tabs), WEB-4.4 and WEB-4.3, WEB-4.11, WEB-3.7 (8-sample burst).
2. **Chat, reactions and system messages:** WEB-18.1 to WEB-18.7, WEB-18.3.1, WEB-18.3.2 (this also makes ready-check
   results, handover and subtitle-share messages visible).
3. **Running a screen:** WEB-5.11.1 to WEB-5.11.7, WEB-5.13.1, WEB-11.19.1, WEB-11.19.3 to WEB-11.19.5, WEB-11.20,
   WEB-6.2, WEB-6.9, WEB-6.10.
4. **People:** WEB-10.3, WEB-10.5, WEB-10.6, WEB-9.4 (viewer menu), WEB-7.1 to WEB-7.4, WEB-7.8, WEB-9.1 to WEB-9.3,
   WEB-8.2, WEB-8.5 to WEB-8.7.
5. **Player controls (moved ahead by the owner, 2026-12-01):** WEB-12.13, WEB-12.7, WEB-12.12 and WEB-12.4 (done).
6. **Playlist parity:** WEB-13.2, WEB-13.P1, WEB-13.14, WEB-13.7, WEB-13.10, WEB-14.3, WEB-13.P2.
7. **YouTube:** WEB-14.P1, WEB-14.5 to WEB-14.10.
8. **Subtitles:** WEB-17.P1, WEB-17.1 to WEB-17.12.
9. **Picture and sound:** WEB-16.1 to WEB-16.3, WEB-16.6 and WEB-12.11 done. Left: WEB-12.5 (browsers have no audio track switching for most files).
10. **Formats:** WEB-15.2 and WEB-15.3 done. Left: WEB-15.4 (remux MKV for browsers that can't open it: a Matroska
    demuxer and fragmented MP4 muxer in a worker, through MSE) and WEB-15.5 (decode AC-3, E-AC-3 and DTS ourselves and
    play them in step with the picture); both are large and Chrome and Edge already open MKV.
11. **Platform:** WEB-12.P2, WEB-12.8, WEB-20.2, WEB-20.4, WEB-20.7, WEB-20.P4, WEB-20.P5, WEB-0.P1, WEB-0.11,
    WEB-2.3, WEB-21.P1, WEB-3.P1, WEB-3.P2, WEB-5.P1, WEB-13.21, WEB-13.22.


## WEB-0. Foundation and governance

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-0.1 | Repositories set up | C-0.1 | ✅ | repo, `.gitignore` |  |
| WEB-0.2 | READMEs | C-0.2 | ✅ | `README.md` |  |
| WEB-0.6 | Licence: GPL-3.0-or-later in every repo | C-0.6 | ✅ | `LICENSE`, `package.json` |  |
| WEB-0.7 | Lint, format and test tooling | C-0.7 | ✅ | `package.json` scripts, `.prettierrc.json` | Typecheck, Prettier, Vitest; no linter (WEB-0.P1) |
| WEB-0.8 | CI on every push and pull request | C-0.8 | ✅ | `.github/workflows/ci.yml` | Typecheck, format, unit, build; then live and e2e against `wrangler dev` from the main repo |
| WEB-0.9 | Roadmaps: this file and one per platform repo | C-0.9 | ✅ | this file |  |
| WEB-0.11 | Changelog per released client | C-0.11 | ✅ | `CHANGELOG.md` | An entry per production deployment that changes behaviour; About links it. No release notes (the web has no releases) |
| WEB-0.P1 | Linter: ESLint with the React hooks rules, in `npm run check` and CI | Platform-only (C-0.7) | ✅ | `eslint.config.js`, `package.json` (`lint`), `.github/workflows/ci.yml` | ESLint and typescript-eslint recommended rules, rules of hooks and exhaustive dependencies as errors; the first run found one missing dependency (the picture click test, harmless) |

## WEB-2. Protocol and contract tests

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-2.2 | Compatibility policy | C-2.2 | ✅ | `core/protocol.ts:152-181`, `core/net.ts:199-200` | unit (`parseServerMessage` ignores unknown types); `isUsable` checks the protocol range |
| WEB-2.3 | Contract tests against `protocol/examples` | C-2.3 | ✅ | `test/contract.test.ts` | Every server example parses with its type; every client message in the spec is sent by `core/session.ts`, except `buffering` (the older form of `status`) and `reanchor` (ignored since one timeline), listed with reasons. Reads a sibling checkout of the main repo or `KINO_PROTOCOL_DIR` (set in CI's live job); skipped without it |
| WEB-2.5 | Error envelope and fatal closes | C-2.5 | ✅ | `core/session.ts:263-270`, `ui/common.tsx:37-62` | `describeError`; close 4000 → "replaced" |

## WEB-3. Identity and connection

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-3.1 | Display name, 1–32 characters, saved locally | C-3.1 | ✅ | `ui/App.tsx:14,234-239,298-336` | `kino.name` in local storage; asked before the first create or join; trimmed, at most 32 |
| WEB-3.2 | Change the display name at any time | C-3.2 | ✅ | `ui/Lobby.tsx:108` | Rename only in the lobby; applies on the next join |
| WEB-3.3 | Device secret | C-3.3 | ✅ | `core/identity.ts:15-23` | UI: manual. `kino.device` (or `kino.device.<profile>`) in local storage |
| WEB-3.4 | Per-screen token | C-3.4 | ✅ | `core/identity.ts:31-33` | live (every session joins with it) |
| WEB-3.5 | Reconnect restores everything | C-3.5 | ✅ | `core/session.ts:273-308` | live (`private screens need the password; members rejoin without it`) |
| WEB-3.6 | Host ownership by owner token (one-time claim) | C-3.6 | ✅ | `core/session.ts:161-166` | live |
| WEB-3.7 | Automatic reconnect after a network drop | C-3.7 | ✅ | `core/session.ts` (`reconnectLoop`) | Delays 300 ms, 1 s, 2 s, 3 s, 5 s for 60 s; asks `/resolve` to tell a closed screen from a network failure; full 8-sample clock burst after the reconnect. Fixed 2026-12-08: a drop during the join's clock burst reconnects (it was ignored). Live tests: `reconnects silently after a network drop`, `a drop during the join's clock burst reconnects` |
| WEB-3.8 | One live session per viewer | C-3.8 | ✅ | `core/session.ts:265-267` | "You joined this screen from another tab or device" |
| WEB-3.9 | Profiles: separate identities on one device | C-3.9 | ✅ | `ui/App.tsx:16`, `core/identity.ts:15` | `?profile=<name>`; UI: manual |
| WEB-3.P1 | Warn before a second tab of the same profile replaces the first | Platform-only | ✅ | `core/tabs.ts`, `ui/App.tsx` (`withName`, `otherTab`) | `BroadcastChannel` per profile: before joining or creating, other tabs in a screen answer within 200 ms; "Use this tab" or Cancel, and how to use `?profile=`. e2e (a second page in the host's browser) |
| WEB-3.P2 | Blocked storage: say that identity won't persist | Platform-only | ✅ | `core/net.ts` (`storageWorks`), `ui/App.tsx` | The lobby says so at start (a new viewer each time, nothing kept). Checked by code review on 2026-12-03, not by hand; no test |

## WEB-4. Theatre discovery and lobby

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-4.1 | Theatre list: live, then cached, then bundled | C-4.1 | ✅ | `core/net.ts:20-79` | unit (`theatre directory`). Cache `kino.servers`; 4 s directory timeout |
| WEB-4.2 | Parallel `/info` probes and theatre latency | C-4.2 | ✅ | `core/net.ts:228-246` | No automated test of `probeAll` or `fastest` |
| WEB-4.3 | Incompatible theatres are unusable, and say why | C-4.3 | 🟨 | `core/net.ts` (`probeProblem`), `ui/Lobby.tsx` | Lobby strip and Create say "needs a newer version of Kino (reload the page)"; unit-tested. UI not yet checked by hand |
| WEB-4.4 | Unavailable theatres greyed out and not usable for create | C-4.4 | 🟨 | `ui/Lobby.tsx` | Unusable theatres are disabled in Create with the reason; Create is blocked with "No theatre is available right now" when none is usable; Refresh re-measures pings. UI not yet checked by hand |
| WEB-4.5 | Create suggests the fastest usable theatre | C-4.5 | ✅ | `ui/Lobby.tsx:323,375` | "Automatic (name, ping)" preselected; UI: manual |
| WEB-4.6 | Unified lobby across theatres | C-4.6 | ✅ | `core/net.ts:248-316` | unit (`mergeLobbies`) |
| WEB-4.7 | Listing fields | C-4.7 | ✅ | `ui/Lobby.tsx:242-259` | Theatre name as text; UI: manual |
| WEB-4.8 | "Now playing" in the listing (host setting) | C-4.8 | ✅ |  | Not in the protocol yet |
| WEB-4.10 | Refresh and ping cadence | C-4.10 | ✅ | `ui/Lobby.tsx:46-60,212` | Refresh fetches `/lobby` only; pings are measured once, when the lobby mounts |
| WEB-4.11 | Partial results with a 3 s per-theatre timeout | C-4.11 | ✅ | `core/net.ts` (`THEATRE_TIMEOUT_MS`) | 3 s for `/info`, `/lobby` and `/resolve` |
| WEB-4.12 | Sort, filter and search | C-4.12 | ✅ | `core/net.ts:320-342` | unit (`unified lobby`) |
| WEB-4.13 | Loading and empty states | C-4.13 | ✅ | `ui/Lobby.tsx:232-240` | UI: manual |
| WEB-4.14 | Full screens shown as full and not joinable | C-4.14 | ✅ | `ui/Lobby.tsx:243-245` | unit (full screens sort last); full rows are disabled |

## WEB-5. Screens: create, join, leave, settings, lifecycle

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-5.1 | Terminology in the UI | C-5.1 | ✅ |  | Theatre, Screen, Host, Co-host, Viewer |
| WEB-5.2 | Create a screen | C-5.2 | ✅ | `ui/Lobby.tsx:290-398` | e2e (create), live |
| WEB-5.2.1 | Name required, 1–64 | C-5.2.1 | ✅ |  | UI: manual |
| WEB-5.2.2 | Public or private, password required for private | C-5.2.2 | ✅ |  | live |
| WEB-5.2.3 | "Hide from lobby" shown only when private | C-5.2.3 | ✅ |  | UI: manual |
| WEB-5.2.4 | Max viewers 2–25, default 10 | C-5.2.4 | ✅ |  | UI: manual |
| WEB-5.3 | Internal screen ID never shown | C-5.3 | ✅ |  | UI: manual |
| WEB-5.5 | Join from the lobby | C-5.5 | ✅ | `ui/Lobby.tsx:65-95` | Resolves first; refreshes the lobby if the screen is gone |
| WEB-5.7 | Snapshot on join | C-5.7 | ✅ | `core/session.ts:244-261` | live |
| WEB-5.8 | Leave frees the seat at once | C-5.8 | ✅ | `core/session.ts:475-486`, `ui/App.tsx:227-232` | e2e (viewer leaves; the host's list updates); `pagehide` also leaves |
| WEB-5.9 | 60 s reconnect grace, shown to others | C-5.9 | ✅ | `ui/ScreenView.tsx:486,505-506` | "reconnecting…", dimmed; UI: manual |
| WEB-5.11 | Screen settings | C-5.11 | ✅ | `ui/Settings.tsx` | Settings dialog (top bar): only changed fields are sent; follows `screen` while open; read-only with the reason without `screen.settings`; errors shown in the dialog. Unit (`settingsChanges`) and browser test |
| WEB-5.11.1 | Rename the screen | C-5.11.1 | ✅ | `ui/Settings.tsx` | 1–64 characters. browser test: the new name reaches the viewer |
| WEB-5.11.2 | Visibility and password | C-5.11.2 | ✅ | `ui/Settings.tsx` | Going private needs a password; an already private screen keeps its password unless a new one is given. Unit |
| WEB-5.11.3 | Hide from lobby | C-5.11.3 | ✅ | `ui/Settings.tsx` | Only when private; going public clears it. Unit |
| WEB-5.11.4 | Max viewers | C-5.11.4 | ✅ | `ui/Settings.tsx` | 2–25. Unit and browser test |
| WEB-5.11.5 | Show devices | C-5.11.5 | ✅ | `ui/Settings.tsx` | Unit |
| WEB-5.11.6 | Auto-advance | C-5.11.6 | ✅ | `ui/ScreenView.tsx:547-556` | Checkbox in the Playlist tab; UI: manual |
| WEB-5.11.7 | Buffering policy | C-5.11.7 | ✅ | `ui/Settings.tsx` | Keep playing or Wait for everyone. Unit |
| WEB-5.13 | Close the screen | C-5.13 | ✅ | `ui/Settings.tsx` | See WEB-5.13.1 and WEB-5.13.2; checked by code review and tests on 2026-12-01, not by hand |
| WEB-5.13.1 | Host closes, with confirmation | C-5.13.1 | ✅ | `ui/Settings.tsx` | "Close screen…" for the host only (not the acting host); asks "Close the screen for everyone?". browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-5.13.2 | Everyone else returns to the lobby with the reason | C-5.13.2 | ✅ | `ui/App.tsx`, `core/session.ts` (`finalMessage`) | Live test; shows the theatre's own reason ("The host closed the screen."); browser test |
| WEB-5.P1 | Back/forward cache: a restored page rejoins or shows the lobby | Platform-only | ✅ | `ui/App.tsx` (`pageshow`) | A page restored with `persisted` while it was in a screen reloads, and the address rejoins that screen. Checked by code review on 2026-12-03, not by hand; no test |

## WEB-6. Invites and private screens

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-6.2 | Code entry: normalised, and accepts a pasted link | C-6.2 | ✅ | `ui/Lobby.tsx`, `ui/App.tsx` | Spaces and dashes ignored; a pasted invite link joins that screen on that theatre. browser test; checked by code review and tests on 2026-12-01, not by hand; fixed in the review: spaces were kept and the letter s dropped |
| WEB-6.3 | Invite link formats | C-6.3 | ✅ | `core/media.ts:113-125` | unit (`invite links`) |
| WEB-6.5 | Join by code across every theatre | C-6.5 | ✅ | `core/net.ts:263-284`, `ui/App.tsx:120-180` | Parallel, first match wins, counts unreachable theatres; the parallel search has no test |
| WEB-6.6 | Private join: password prompt in place | C-6.6 | ✅ | `ui/App.tsx:91-118,338-379` | live |
| WEB-6.8 | Members rejoin without the password | C-6.8 | ✅ | `ui/App.tsx:19-34` | live; `kino.member` remembers joined screens so the password isn't asked again |
| WEB-6.9 | Invite panel: code and links with copy | C-6.9 | ✅ | `ui/ScreenView.tsx` (`InviteDialog`) | Code with Copy code; invite link (app or browser) and browser-only link with Copy; sharing sentence. browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-6.10 | Regenerate the code | C-6.10 | ✅ | `ui/ScreenView.tsx` (`InviteDialog`) | Asks "Make a new code? The old code and links stop working." browser test: the new code reaches every client and the old one stops resolving; checked by code review and tests on 2026-12-01, not by hand; fixed in the review: the address bar follows the new code |
| WEB-6.11 | `screen.invite` controls who sees the code | C-6.11 | ✅ |  | Spec and code disagree (Appendix B 8) · decide first |
| WEB-6.12 | Opening invite links on each platform | C-6.12 | ✅ | `ui/App.tsx:210-225` | `#<theatre>/<code>` on load and on `hashchange`; UI: manual |

## WEB-7. Host, co-hosts and handover

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-7.1 | Appoint and remove co-hosts | C-7.1 | ✅ | `ui/Viewers.tsx`, `core/rbac.ts` | Host-only menu actions; the full ordered list is sent, away co-hosts kept. Unit and browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-7.2 | Co-host priority order | C-7.2 | ✅ | `ui/Viewers.tsx` | Move up / Move down. Unit; checked by code review and tests on 2026-12-01, not by hand |
| WEB-7.3 | Away co-hosts listed | C-7.3 | ✅ | `ui/Viewers.tsx` | "Away: name (co-host #n)" from `cohosts`, with remove and reorder; checked by code review and tests on 2026-12-01, not by hand |
| WEB-7.4 | Acting host takes over the timeline | C-7.4 | ✅ | `core/session.ts` (`setViewers`) | "acting host" badge; the engine becomes the timeline authority. Live test `a co-host stands in while the host is away and hands back`; checked by code review and tests on 2026-12-01, not by hand |
| WEB-7.5 | Acting host limits | C-7.5 | ✅ | `core/rbac.ts` (`viewerActions`) | The acting host isn't offered co-host changes, ownership, closing, or actions on co-hosts. Unit; checked by code review and tests on 2026-12-01, not by hand |
| WEB-7.8 | Transfer ownership | C-7.8 | ✅ | `ui/Viewers.tsx` | "Make host…" with confirmation. browser test hands over and back; checked by code review and tests on 2026-12-01, not by hand |

## WEB-8. Roles and permissions

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-8.1 | Permission catalogue (19 permissions) | C-8.1 | ✅ | `core/protocol.ts:226-246` | Constants match the theatre |
| WEB-8.2 | Role model and limits | C-8.2 | ✅ | `ui/Roles.tsx` | Name 1–32, colour presets or none, rank 1 to your rank − 1; "New role" disabled at 20; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.4 | Resolution order; effective permissions from the theatre | C-8.4 | ✅ | `core/protocol.ts:50` | Uses `ViewerInfo.permissions` only |
| WEB-8.5 | Roles page | C-8.5 | ✅ | `ui/Roles.tsx` | Roles page from the Viewers tab; anyone can open it; theatre rejections shown on the page; fixed in the review: a refused create or edit now shows on the roles page (it closed first); not covered by a test |
| WEB-8.5.1 | List roles by rank, with colour | C-8.5.1 | ✅ | `ui/Roles.tsx` | By rank with colour dot; locked roles marked; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.5.2 | Create a role | C-8.5.2 | ✅ | `ui/Roles.tsx` | Default rank just above your highest manageable role; only permissions you hold. browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.5.3 | Edit a role | C-8.5.3 | ✅ | `ui/Roles.tsx`, `core/rbac.ts` (`roleAccess`) | Only roles below you. Unit; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.5.4 | Delete a role | C-8.5.4 | ✅ | `ui/Roles.tsx` | Custom roles below you, with confirmation. Unit; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.5.5 | Built-in roles: Viewer permissions only; Co-host read-only | C-8.5.5 | ✅ | `ui/Roles.tsx` | Viewer: permissions only. Co-host: read-only. Unit; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.6 | Assign roles to viewers | C-8.6 | ✅ | `ui/Viewers.tsx` | Role toggles in the viewer menu. Unit and browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-8.7 | Per-viewer overrides: Inherit, Allow, Deny | C-8.7 | ✅ | `ui/Roles.tsx` (`OverridesDialog`) | Inherit (allowed / not allowed), Allow (disabled without it), Deny. browser test; checked by code review and tests on 2026-12-01, not by hand; fixed in the review (theatre): keeping an allow someone else granted no longer refuses the save |
| WEB-8.9 | Permission-aware UI | C-8.9 | 🟨 | `ui/*` | Everything with UI now follows the effective permissions; fixed in the review: links follow `playlist.add_external`, files `playlist.add` (links needed both); not covered by a test |
| WEB-8.10 | Roles shown in the viewer list | C-8.10 | ✅ | `ui/Viewers.tsx` | Role chips with a colour dot (C-23.3.1). browser test |

## WEB-9. Moderation

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-9.1 | Chat mute and unmute | C-9.1 | ✅ | `ui/Viewers.tsx` | Chat-mute / Unmute chat; icon for everyone. browser test |
| WEB-9.2 | Kick | C-9.2 | ✅ | `ui/Viewers.tsx` | browser test: kicked viewer back in the lobby with the reason, then rejoins; checked by code review and tests on 2026-12-01, not by hand |
| WEB-9.3 | Ban | C-9.3 | ✅ | `ui/Viewers.tsx` | Confirmation first. browser test: banned viewer removed and refused on rejoin; checked by code review and tests on 2026-12-01, not by hand |
| WEB-9.4 | Viewer actions menu, filtered by rank and permission | C-9.4 | ✅ | `ui/Viewers.tsx`, `core/rbac.ts` | ⋯ menu with only the actions you may take (rank and permission); "No actions available"; never for yourself. Unit and browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-9.5 | Being kicked or banned | C-9.5 | ✅ | `ui/App.tsx` | Shows the theatre's reason ("You were removed from the screen." / "You are banned from this screen."); a refused rejoin says "You can't join this screen." browser test |

## WEB-10. Viewers panel: devices, latency and sync status

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-10.1 | Viewer rows: name, you, host, acting host, co-host #n | C-10.1 | ✅ | `ui/ScreenView.tsx:478-518` | UI: manual |
| WEB-10.2 | Device reported in `hello` | C-10.2 | ✅ | `core/session.ts:235` | `windows`, `web` (`linux`, `android` later) |
| WEB-10.3 | Device icon per viewer | C-10.3 | ✅ | `ui/Viewers.tsx` (`DeviceIcon`) | Icons with the platform name as tooltip and accessible name. browser test; checked by code review and tests on 2026-12-01, not by hand; the icons' look not seen by a person |
| WEB-10.4 | Show devices off: no devices sent or shown | C-10.4 | ✅ | `ui/ScreenView.tsx:510` | UI: manual |
| WEB-10.5 | Own latency, updated live | C-10.5 | ✅ | `ui/Viewers.tsx`, `ui/ScreenView.tsx` | "Your ping" in the Viewers tab and in the player bar, with bands; checked by code review and tests on 2026-12-01, not by hand |
| WEB-10.6 | Others' latency with colour bands | C-10.6 | ✅ | `ui/Viewers.tsx` (`Ping`), `core/rbac.ts` (`latencyBand`) | Green < 100 ms, yellow 100–250, red > 250, "–" when unknown. Unit; checked by code review and tests on 2026-12-01, not by hand; the colours not seen by a person |
| WEB-10.7 | RTT reported after every clock sync | C-10.7 | ✅ | `core/session.ts:377-384` | live (after every burst) |
| WEB-10.8 | Sync status per viewer (six states) | C-10.8 | ✅ | `ui/ScreenView.tsx:17-24,508` | Coloured words; UI: manual |
| WEB-10.9 | Status reporter: on change only, buffering after 2 s | C-10.9 | ✅ | `core/sync.ts:426-473` | unit (`StatusReporter`) |
| WEB-10.10 | Reconnecting viewers dimmed | C-10.10 | ✅ | `ui/ScreenView.tsx:486,505` | UI: manual |
| WEB-10.11 | Chat-mute icon | C-10.11 | ✅ | `ui/ScreenView.tsx:494` | UI: manual |

## WEB-11. Sync engine

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-11.1 | Sync only, never stream | C-11.1 | ✅ |  | By design: files play from memory, nothing is uploaded |
| WEB-11.2 | Clock sync burst on join | C-11.2 | ✅ | `core/sync.ts:78-116`, `core/session.ts:377-384` | unit (`ClockSync`) |
| WEB-11.3 | Periodic re-sync and smoothing | C-11.3 | ✅ | `core/session.ts:393-396`, `core/sync.ts:102-115` | unit (`blends small changes and replaces large jumps`) |
| WEB-11.4 | Immediate re-sync when RTT jumps by more than 50% | C-11.4 | ✅ | `core/sync.ts` (`rttJumped`), `core/session.ts` (`runBurst`) | As defined in §14.3: a 3-sample re-sync round whose RTT (median of its best 3) is over 1.5 × the committed RTT and at least 20 ms more is not committed; an 8-sample burst runs at once instead (at most once per 10 s). No extra messages (§20). Unit tests; live test against Aurora |
| WEB-11.5 | Anchors and `seq` ordering | C-11.5 | ✅ | `core/sync.ts:246-260` | unit (`ignores stale anchors`) |
| WEB-11.6 | Expected position (latency compensation) | C-11.6 | ✅ | `core/protocol.ts:18-20` | unit (`expected position`) |
| WEB-11.7 | Scheduled start | C-11.7 | ✅ | `core/sync.ts:304-324` | unit (`starts a scheduled start on time`) |
| WEB-11.8 | Anchors applied on arrival | C-11.8 | ✅ | `core/sync.ts:246-260` | unit (`applies a new anchor on arrival, not on the next tick`) |
| WEB-11.9 | Drift measurement | C-11.9 | ✅ | `core/sync.ts:359-365` | unit |
| WEB-11.10 | Green zone with hysteresis | C-11.10 | ✅ | `core/sync.ts:131-145` | unit (`keeps correcting until the exit threshold`) |
| WEB-11.11 | Exact seek while paused | C-11.11 | ✅ | `core/sync.ts:293-302` | unit (`pauses exactly at a paused anchor`); ignores the personal offset while paused |
| WEB-11.12 | Smooth rate controller with pitch correction | C-11.12 | ✅ | `core/sync.ts:120-151`, `player/html5.ts:10` | unit (`RateController`), e2e; `preservesPitch` |
| WEB-11.13 | Hard seek with learned seek latency | C-11.13 | ✅ | `core/sync.ts:384-406` | unit (`hard-seeks when far off, then learns the seek latency`, throttle tests) |
| WEB-11.14 | Late anchors | C-11.14 | ✅ | `core/sync.ts:349-357` | unit (`host obeys a seek that arrives after its start time`) |
| WEB-11.15 | One timeline: no host re-anchor | C-11.15 | ✅ | `core/sync.ts`, `core/session.ts` | The host follows the anchor like a viewer and never sends `reanchor`. Unit (a player that jumps to 0 is put back; a small drift is eased with speed) and browser test |
| WEB-11.16 | Late join and reconnect catch-up | C-11.16 | ✅ | `core/sync.ts:337-347` | live, e2e (within 100 ms after play and seek) |
| WEB-11.17 | Buffering policy "Wait for everyone" | C-11.17 | ✅ | `ui/ScreenView.tsx:206-215` | Banner "Waiting for …" with Resume anyway for `playback.toggle` holders; UI: manual |
| WEB-11.18 | Playlist transitions | C-11.18 | ✅ | `core/sync.ts:328-335` | unit (`a shorter copy waits at its end without seek loops`) |
| WEB-11.19 | Ready check | C-11.19 | ✅ | `ui/Ready.tsx` | See sub-tasks; checked by code review and tests on 2026-12-01, not by hand |
| WEB-11.19.1 | Start a ready check | C-11.19.1 | ✅ | `ui/ScreenView.tsx` | "Ready check" in the top bar with `screen.ready_check`. browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-11.19.2 | Prompt with Ready and Not yet | C-11.19.2 | ✅ | `ui/ScreenView.tsx:216-226` | Banner with Ready and Not yet; UI: manual |
| WEB-11.19.3 | Live tally | C-11.19.3 | ✅ | `ui/Ready.tsx` (`readyTally`) | Among connected viewers. Unit and browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-11.19.4 | 30 s countdown | C-11.19.4 | ✅ | `ui/Ready.tsx` | From the theatre's deadline. browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-11.19.5 | Result shown | C-11.19.5 | ✅ | `ui/Ready.tsx` | For 5 s over the video; also in chat (from the theatre). browser test; checked by code review and tests on 2026-12-01, not by hand |
| WEB-11.20 | Personal sync offset | C-11.20 | ✅ | `ui/ScreenView.tsx` (`OffsetControl`) | ⏱ in the player bar, −2000 to +2000 ms, local only, remembered. browser test |
| WEB-11.21 | Sync readout for the viewer | C-11.21 | ✅ | `ui/ScreenView.tsx:422-426,451-476` | Zone, drift and rate in the controls bar; UI: manual |
| WEB-11.22 | Shared sync test vectors across engines | C-11.22 | ✅ |  |  |
| WEB-11.23 | Sleep, lock and background behaviour | C-11.23 | ✅ | `core/session.ts` (`tick`), `core/ticker.ts` | Through WEB-11.P1: a tick gap over 3 s (sleep, lock, a frozen tab) runs a full clock burst (live test `a long gap between ticks`); a hidden tab keeps ticking from a worker, 30 minutes hidden checked by hand |
| WEB-11.P1 | Keep the engine ticking in background tabs | Platform-only (C-11.23) | ✅ | `core/ticker.ts`, `core/ticker.worker.ts`, `core/session.ts` (`tick`) | Ticks come from a dedicated worker (falls back to `setInterval`); the engine step is capped at 1 s; a gap over 3 s runs a full clock burst (live test `a long gap between ticks`). Worker loads under the production CSP. 30 minutes hidden checked by hand |

## WEB-12. Media player

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-12.1 | Playback engine integration | C-12.1 | ✅ | `player/html5.ts`, `player/controller.ts` | e2e (a real `<video>`) |
| WEB-12.2 | Core playback controls | C-12.2 | ✅ | `ui/ScreenView.tsx:367-449` | e2e (play, seek, pause) |
| WEB-12.3 | Fine playback rate with pitch correction | C-12.3 | ✅ | `player/html5.ts:10` | `preservesPitch = true` |
| WEB-12.4 | Seek bar with hover preview time | C-12.4 | ✅ | `ui/ScreenView.tsx` (`Controls`), `core/media.ts` (`seekTimeAt`) | The time under the pointer, of the drag, or of the focused value, above the bar; elapsed and total beside it; with focus, ←/→ step 5 s. Unit and e2e (hovering the middle shows half the length); checked by code review and tests on 2026-12-01, not by hand |
| WEB-12.5 | Audio track selection | C-12.5 | ⬜ |  | Not built (WEB-12.P4) |
| WEB-12.6 | Fullscreen | C-12.6 | ✅ | `ui/ScreenView.tsx:108-111` | Button, F, double-click on the video; UI: manual |
| WEB-12.7 | Keyboard shortcuts | C-12.7 | ✅ | `core/shortcuts.ts`, `ui/ScreenView.tsx` | Every key of C-12.7 (↑/↓, N/P and Home added), with the Windows app's rules: whatever has focus except text entry; a focused button keeps Space and Enter; a focused list or other slider keeps its arrows; held toggles don't repeat; held seeks step four times a second; ignored with Ctrl, Alt or Meta. Unit (`shortcuts.test.ts`), e2e (Space, ↓/↑, Home); checked by code review and tests on 2026-12-01, not by hand |
| WEB-12.8 | Touch gestures | C-12.8 | ✅ |  | Not built |
| WEB-12.9 | Buffering and end-of-file detection | C-12.9 | ✅ | `player/html5.ts:30-33` | `seeking`, or `readyState < HAVE_FUTURE_DATA` while playing |
| WEB-12.10 | System media controls go through the screen | C-12.10 | ✅ | `ui/mediaSession.ts` | Media Session: play, pause, stop, next, previous, seek forward/back and seek-to go through the screen with the same permissions; metadata shows the item and screen. Browser test checks the metadata; media keys checked by hand |
| WEB-12.11 | Keep the display awake while playing | C-12.11 | ✅ | `ui/ScreenView.tsx` (`useWakeLock`) | Screen Wake Lock while the screen plays (files, links and YouTube), released when paused, asked for again when the tab is visible; refused requests are ignored. Checked by code review on 2026-12-03, not by hand; no test (headless Chrome has no display) |
| WEB-12.12 | Player layout | C-12.12 | ✅ | `ui/ScreenView.tsx` (top bar, `Controls`), `ui/Viewers.tsx`, `ui/Icon.tsx` | The Windows layout: title and "N viewers \| screen \| ping ● theatre" on top, Screen settings for those who may change something there, Leave; seek row with hh:mm:ss times; the same icon buttons. Invite, Settings (read-only for viewers, with diagnostics) and Ready check moved to the Viewers tab. Audio track and subtitles are shown disabled until WEB-12.P4 and phase 17. No chapter marks: browsers don't expose a file's chapters. e2e; checked from a browser-test screenshot, not by hand |
| WEB-12.13 | Fullscreen controls fade, and the pointer hides with them | C-12.13 | ✅ | `ui/ScreenView.tsx` (`wake`), `ui/styles.css` (`.stage:fullscreen`) | The bars lie over the picture with a shade; 3 s without mouse, touch or keyboard input while playing; they stay while the pointer is on them or the offset pop-up is open. e2e (hidden after 3 s, back on a mouse move); fixed in the review: notices and toasts move clear of the bars; a pause by anyone brings them back; a tap that wakes the bars doesn't also play or pause; not covered by a test |
| WEB-12.14 | Click to play or pause, double-click for fullscreen | C-12.14 | ✅ | `ui/ScreenView.tsx` (`onVideoClick`) | 250 ms wait before a click toggles. e2e (a double-click sends nothing, a click sends play); checked by code review and tests on 2026-12-01, not by hand |
| WEB-12.P1 | Autoplay policy: "Click to start" when the browser blocks playback | Platform-only | ✅ | `player/html5.ts:41-43`, `ui/ScreenView.tsx:283-289` | UI: manual |
| WEB-12.P2 | Phone and tablet browsers | Platform-only | ⬜ | `ui/styles.css:554-569` | iOS Safari: `volume` is read-only (hide the slider), only the `<video>` can go fullscreen (`webkitEnterFullscreen`), a tap is needed for sound; Android Chrome; layouts from 320 px |
| WEB-12.P3 | Picture-in-picture keeps sync (optional) | Platform-only | ⬜ |  | The engine keeps driving the same `<video>`; check controls and the hold state |
| WEB-12.P4 | Audio tracks where the browser exposes them | Platform-only (C-12.5) | ⬜ |  | `HTMLMediaElement.audioTracks` (Safari; behind a flag in Chromium); otherwise through the remux pipeline (WEB-15.4) |
| WEB-12.15 | Time elapsed or remaining | C-12.15 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |
| WEB-12.16 | Chapters list with pictures (a drop-up) | C-12.16 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |

## WEB-13. Local media, playlists and file matching

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-13.1 | Pick a single local file | C-13.1 | ✅ | `ui/ScreenView.tsx:150-157`, `player/controller.ts:161-194` | e2e |
| WEB-13.2 | Add a folder | C-13.2 | ✅ | `ui/ScreenView.tsx` (`pickFolder`, `droppedFiles`), `core/media.ts` (`topLevelMedia`) | "＋ Folder" or a dropped folder adds its top-level media in natural order; files already mapped aren't added again. Unit (`topLevelMedia`); the folder picker isn't in the browser test |
| WEB-13.3 | Multi-select files | C-13.3 | ✅ | `ui/ScreenView.tsx:150-157` | `input multiple`; UI: manual |
| WEB-13.4 | Natural A–Z order, ignoring case | C-13.4 | ✅ | `core/media.ts:73` | unit (`natural sort orders numbers by value`) |
| WEB-13.5 | The same media file types on every platform | C-13.5 | ✅ | `core/media.ts:75-84` | The same 26 extensions as Windows |
| WEB-13.6 | Drag files in from the system | C-13.6 | ✅ | `ui/ScreenView.tsx:141-148` | Drop on the player; the highlight says what will happen; UI: manual |
| WEB-13.7 | Host-defined order: drag and drop, Move up and Move down | C-13.7 | ✅ | `ui/ScreenView.tsx` (`Playlist`) | Move up, Move down (e2e) and dragging a row (not in the browser test); each sends `playlist.move` |
| WEB-13.8 | Remove an item | C-13.8 | ✅ | `ui/ScreenView.tsx:606-610` | UI: manual |
| WEB-13.9 | Play an item now | C-13.9 | ✅ | `ui/ScreenView.tsx:601-605` | UI: manual |
| WEB-13.10 | "Open now" for a file or a link | C-13.10 | ✅ | `player/controller.ts` (`offerFiles`), `ui/ScreenView.tsx` (`addLink`, `LinkDialog`) | "Open now…" (one file) and the link dialog's "Open now" send `load`; a file already on the playlist plays that item. Not in the browser test |
| WEB-13.11 | Playlist limits and chunked adds | C-13.11 | ✅ | `player/controller.ts:190-191` | Chunks of 100 |
| WEB-13.12 | Automatic matching: duration first, then name | C-13.12 | ✅ | `core/media.ts:41-70` | unit (`auto-maps duration then name, each file once`, `keeps manual mappings`) |
| WEB-13.13 | "Choose my file…" per item | C-13.13 | ✅ | `player/controller.ts:197-209` | e2e (📁 per item, "Choose file…") |
| WEB-13.14 | "Match my files…" (folder or several files) | C-13.14 | ✅ | `player/controller.ts` (`matchFiles`), `ui/ScreenView.tsx` | "Match my files…" and "Match a folder…" for anyone, without adding; "Matched n of m items". e2e; checked by code review and tests on 2026-12-01, not by hand |
| WEB-13.15 | "Pick your file" when an unmapped item comes up | C-13.15 | ✅ | `ui/ScreenView.tsx:269-282` | unit (`holds while the current item has no file loaded`), e2e |
| WEB-13.16 | Duration tolerance max(2 s, 0.5%) | C-13.16 | ✅ | `core/media.ts:15-18` | unit |
| WEB-13.17 | Name comparison | C-13.17 | ✅ | `core/media.ts:21-32` | unit |
| WEB-13.18 | Mismatch indicator and "different name" note | C-13.18 | ✅ | `ui/ScreenView.tsx:297-301,575-587` | unit; banner over the video; UI: manual |
| WEB-13.19 | Only name and duration leave the device | C-13.19 | ✅ | `player/controller.ts:88-98` | Files play from object URLs; only name and duration are sent |
| WEB-13.20 | Mixed playlists | C-13.20 | ✅ | `player/controller.ts:81-85` | YouTube items show "Can't play here" |
| WEB-13.21 | Resume position | C-13.21 | ✅ | `core/resume.ts`, `ui/ScreenView.tsx` (`useResume`) | Saved every 5 s while playing (files by name and length, links by address); under 10 s ignored, within 15 s of the end forgotten, at most 500. In a screen never applied by itself: someone who may seek is offered "Resume from m:ss" while the item is near its start. Watching alone (WEB-13.22): applied when the file is ready, with "Resumed at m:ss · Home restarts"; the same key as in a screen, so either resumes the other (`core/solo.ts`, `player/solo.ts`). Unit, e2e (in a screen and alone); checked by code review and tests on 2026-12-04, not by hand |
| WEB-13.22 | Watch alone, outside a screen | C-13.22 | ✅ | `core/solo.ts`, `player/solo.ts`, `ui/SoloView.tsx`, `ui/Lobby.tsx`, `ui/App.tsx` | Lobby: "Watch alone: Open a file · Play a link" and a drop anywhere on the lobby. The player alone uses the same `<video>`, with play/pause, seek, 10 s back and forward, volume (to 100%), fullscreen, picture settings, your own subtitles, shortcuts (not N/P), click and double-click, Media Session ("Kino") and Wake Lock; title = file name or link, "Not in a screen"; Previous/Next off; no chat, viewers, playlist, ready check, offset or sync details. Resume as WEB-13.21. **Lobby** pauses it and shows "Playing alone: … · Back to video · Close". Creating or joining a screen offers a file with open now, added only to an empty playlist (so a new screen starts with it), else matched; a link isn't carried. YouTube links don't play alone (refused with a reason; Windows can't either). Unit (`test/solo.test.ts`), e2e (open alone, YouTube refused, resume notice, Home, Previous/Next off, back to the lobby, a new screen starts with the file); checked by code review and tests on 2026-12-04, not by hand |
| WEB-13.P1 | Folders: `webkitdirectory` picker and dropped folders | Platform-only (C-13.2, C-13.14) | 🟨 | `ui/ScreenView.tsx` (`pickFolder`, `droppedFiles`) | `webkitdirectory` picker; dropped folders walked with `webkitGetAsEntry()` (top level). Not in the browser test |
| WEB-13.P2 | After a reload, files must be chosen again: say so | Platform-only | ✅ | `ui/ScreenView.tsx` ("Choose your copy") | The prompt says browsers forget chosen files on a reload; remembering File System Access handles stays optional; checked by code review and tests on 2026-12-01, not by hand |

## WEB-14. External media: links and YouTube

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-14.1 | Add a link: direct URL or YouTube, detected | C-14.1 | ✅ | `ui/ScreenView.tsx:672-714`, `core/media.ts:89-99` | unit (`YouTube ids`) |
| WEB-14.2 | Direct URL items play on every viewer | C-14.2 | ✅ | `player/controller.ts:99-103` | Limited to the browser's codecs; UI: manual |
| WEB-14.3 | URL items get a duration, so they end and auto-advance | C-14.3 | ✅ | `core/media.ts` (`probeLinkDuration`), `ui/ScreenView.tsx` (`addLink`), `player/controller.ts` (`onLoaded`) | Links probed (metadata, 10 s) before they're sent; the host sends `item.duration` once its player knows a length the item lacks. Th smoke covers the theatre side; checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.5 | YouTube player | C-14.5 | ✅ | `player/controller.ts:81-85` | `player/youtube.ts` (`YouTubePlayback`) behind `player/switch.ts`: YouTube's controls hidden, Kino's drive it; position every 200 ms, extrapolated; volume and mute follow Kino's. e2e (plays a YouTube item in sync); checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.6 | YouTube sync rules | C-14.6 | ✅ | `core/sync.ts:53-62` | `YOUTUBE_SETTINGS` while a YouTube item is current: no speed changes, seeks past 1.5 s; checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.7 | Ads and YouTube buffering count as buffering | C-14.7 | ✅ |  | YouTube's buffering state, and "unstarted" while asked to play (an ad or a click-to-play wall), count as buffering (`isBuffering`); checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.8 | End of a YouTube item: wait for everyone, host can skip | C-14.8 | ✅ | `player/controller.ts` | Each client sends `item.ended` when its player reaches the end; one that can't play it (an error) sends it at once and says why, so the screen is never held up; Next skips at any time (e2e); checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.9 | YouTube titles | C-14.9 | ✅ | `ui/ScreenView.tsx:692` | Title from YouTube oEmbed (no key), falling back to "YouTube video {id}". e2e (the item gets the video's title); checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.10 | YouTube errors explained | C-14.10 | ✅ |  | 101/150 "The owner doesn't allow this video to be played outside YouTube", 100 "This video is private or was removed", others "YouTube couldn't play this video (error n)"; the viewer shows "no file" to the others and the screen isn't held up; checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.11 | A link that won't play says why | C-14.11 | ✅ | `player/controller.ts` (`linkProblem`, `probeLink`) | Names a refusal ("The link answered 403…"), a web page given as a video link, or a network error; otherwise says the server may refuse it or the format isn't supported, instead of blaming the format alone. Unit and e2e (a 404 link); checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.P1 | YouTube IFrame API in the browser | Platform-only (C-14.5) | ✅ | `public/_headers`, `player/` | The IFrame API loaded straight from `https://www.youtube.com/iframe_api` (CSP `script-src` allows it); the player is a frame over the video area that ignores the mouse; "Tap to start" when the browser wants a gesture. e2e; checked by code review and tests on 2026-12-01, not by hand |
| WEB-14.12 | Google Drive share links play | C-14.12 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |
| WEB-14.13 | Your own link for a link item | C-14.13 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |

## WEB-15. Codecs and formats

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-15.2 | Unsupported formats: a message that names the codec | C-15.2 | ✅ | `core/formats.ts` (`playProblem`), `player/controller.ts` (`onError`) | Names the container or codec ("This file's audio is DTS, which this browser can't decode…") and says what to do (another copy, Chrome or Edge, Kino for Windows); a file that then fails to load shows that message until the item changes, and the viewer shows as having no file. Unit, e2e |
| WEB-15.3 | Web: know what this browser can play | C-15.3 | ✅ | `core/formats.ts` (`probeMedia`, `thisBrowser`), `player/controller.ts` (`read`) | When a file is added, matched or chosen, a small reader takes the codec ids from the header (MP4/MOV sample entries and `esds`, Matroska/WebM `Tracks`; AVI, MPEG-TS, WMV and FLV by their first bytes), reading slices, never the whole file, and asks `MediaSource.isTypeSupported` and `canPlayType`; a warning stays until dismissed and comes back while that file is current. No dependency (mp4box.js isn't needed for codec ids). `decodingInfo` isn't asked: it needs the picture size and frame rate, which the reader doesn't take. Unknown codecs get the benefit of the doubt. Unit, e2e (DTS in an MKV, in real Chrome) |
| WEB-15.4 | Web: remux unsupported containers (MKV → fragmented MP4) | C-15.4 | ✅ |  |  |
| WEB-15.5 | Web: decode unsupported audio (AC-3, E-AC-3, DTS) | C-15.5 | ⬜ |  |  |

## WEB-16. Viewer customisation (local only)

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-16.1 | Zoom 50–400% with pan | C-16.1 | ✅ | `core/view.ts` (`pictureBox`), `ui/ScreenView.tsx` (`PicturePanel`, `usePictureBox`) | In the Picture and sound pop-up: 5% steps; pan sliders (±100%) appear above 100%. Not for YouTube items. Unit, e2e (200% doubles the picture) |
| WEB-16.2 | Aspect ratio override | C-16.2 | ✅ | `core/view.ts` (`ASPECTS`) | Original, 16:9, 4:3, 21:9, 2.35:1, 1:1; the `<video>` is sized with `object-fit: fill`, so an override stretches. Unit |
| WEB-16.3 | Fit modes | C-16.3 | ✅ | `core/view.ts` (`pictureBox`) | Fit, Fit width, Fit height, Stretch, Fill (crop); it follows the box size and the video's own size. Unit (all five), e2e (Fill covers the box) |
| WEB-16.4 | Volume 0–100% and mute | C-16.4 | ✅ | `ui/ScreenView.tsx:427-442` | Slider and M; the volume is remembered on this device (mute is not); UI: manual |
| WEB-16.5 | Volume boost to 200% with a one-time disclaimer | C-16.5 | — |  | Not on the web (owner decision, 2026-12-04): the volume stops at 100%. Windows keeps its boost |
| WEB-16.6 | Remember preferences: defaults and per file | C-16.6 | ✅ | `core/view.ts` (`viewFor`, `saveView`, `resetView`, `savedVolume`) | Zoom, pan, aspect and fit as defaults, or for one file with "Remember for this file only" (a link by its address, a file by name and length); "Reset to defaults" drops the file's override, and a second time the defaults. Volume, offset and subtitle settings are remembered as defaults only. No boost on the web, so no boost acceptance. e2e |
| WEB-16.7 | Local-only guarantee | C-16.7 | ✅ |  | Picture, volume, offset and subtitle settings stay in `localStorage`; no protocol message carries them |
| WEB-16.9 | Volume by mouse wheel, with an indicator over the video | C-16.9 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |

## WEB-17. Subtitles

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-17.1 | Load an external subtitle file | C-17.1 | ✅ | `ui/Subtitles.tsx` | "Load a file…" takes .srt, .vtt, .ass, .ssa, used at once as "Your file: {name}". e2e; checked by code review and tests on 2026-12-01, not by hand |
| WEB-17.2 | A same-named file next to the video | C-17.2 | 🟨 | `player/controller.ts` (`subtitleFor`), `core/subs.ts` (`matchesVideo`) | A subtitle file offered with the video (picked or dropped together, or in the folder) named after it (`movie.srt`, `movie.en.srt`) is listed as "Next to the video", not turned on. Unit (`matchesVideo`); not in the browser test |
| WEB-17.3 | Formats: SRT, WebVTT, ASS/SSA | C-17.3 | ✅ | `core/subs.ts` | SRT, WebVTT and ASS/SSA read and drawn by Kino over the picture; ASS styling and positions are dropped (the text is kept). Unit |
| WEB-17.4 | Embedded tracks ("In the file") | C-17.4 | 🟨 |  | Browsers don't expose a file's embedded text tracks; needs the remux pipeline (WEB-15.4) |
| WEB-17.6 | "Also share with viewers" (upload) | C-17.6 | ✅ | `ui/Subtitles.tsx`, `core/net.ts` | "Also share with viewers" (with `subtitles.share`) uploads it gzip'd, 1 MB at most. e2e; checked by code review and tests on 2026-12-01, not by hand |
| WEB-17.7 | Stop sharing (unshare) | C-17.7 | 🟨 | `ui/Subtitles.tsx` | "Stop sharing" for the chosen shared file (yours, or with `subtitles.share`; the theatre checks the rank); anyone showing it goes back to Off. Not in the browser test |
| WEB-17.8 | Download shared subtitles | C-17.8 | ✅ | `ui/ScreenView.tsx`, `core/net.ts` | Downloaded once when chosen, gunzipped, parsed by its format. e2e (the viewer sees the host's shared file); checked by code review and tests on 2026-12-01, not by hand |
| WEB-17.9 | Viewer's choice per item | C-17.9 | ✅ | `ui/ScreenView.tsx` (`subChoices`) | Off, a shared file, or your own file, per item, kept while you're in the screen; no embedded tracks (WEB-17.4) |
| WEB-17.10 | Timing offset per file, ±10 s | C-17.10 | ✅ | `ui/Subtitles.tsx` | ±10 s in 100 ms steps, per subtitle file, remembered on this device. Not in the browser test |
| WEB-17.11 | Style | C-17.11 | ✅ | `ui/Subtitles.tsx` | Size, white or yellow, background box; remembered on this device. Not yet: font, outline, box opacity, position |
| WEB-17.12 | "{name} shared subtitles" announcement | C-17.12 | ✅ | theatre, `ui/Chat.tsx` | The theatre posts "{name} shared subtitles: {file} (for {item})" and the chat shows system messages; checked by code review and tests on 2026-12-01, not by hand |
| WEB-17.P1 | Subtitle rendering in the browser | Platform-only (C-17.3) | ✅ | `core/subs.ts`, `ui/Subtitles.tsx` (`SubtitleLayer`) | Kino draws the lines itself over the picture (offset and style for every format; clear of the fullscreen bars). e2e; checked by code review and tests on 2026-12-01, not by hand |

## WEB-18. Chat, reactions and GIFs

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-18.1 | Text chat with an unread count | C-18.1 | ✅ | `ui/Chat.tsx`, `ui/ScreenView.tsx` | Chat tab; 500-character input; unread badge; links shown as text. Browser test; checked by hand |
| WEB-18.2 | Chat history for late joiners | C-18.2 | ✅ | `core/session.ts`, `ui/Chat.tsx` | Shown on join, de-duplicated by id. Browser test; checked by hand |
| WEB-18.3 | Emoji reactions | C-18.3 | ✅ | `ui/Chat.tsx`, `ui/ScreenView.tsx` | Browser test; checked by hand |
| WEB-18.3.1 | Send a reaction | C-18.3.1 | ✅ | `ui/Chat.tsx` | Reaction bar, follows `chat.react` and mute. Browser test; checked by hand |
| WEB-18.3.2 | Reactions float over the video for 3 s | C-18.3.2 | ✅ | `ui/ScreenView.tsx`, `ui/styles.css` | 3 s with the sender's name, at most 6, never stored. Browser test; checked by hand |
| WEB-18.4 | GIF search (GIPHY, key kept on the device) | C-18.4 | ✅ | `core/chat.ts`, `ui/Chat.tsx` | User's own GIPHY key in local storage only. Unit (parse); browser test with `KINO_GIPHY_KEY` (not in CI); checked by hand |
| WEB-18.5 | Pasted GIF links | C-18.5 | ✅ | `core/chat.ts` (`isGifLink`) | Same allow list as the theatre. Unit and browser test; checked by hand |
| WEB-18.6 | System messages | C-18.6 | ✅ | `ui/Chat.tsx` | Browser test; checked by hand |
| WEB-18.7 | Chat permissions and muted state | C-18.7 | ✅ | `ui/Chat.tsx` | Permissions, mute and "Slow down a little" (browser test); mute checked by hand |
| WEB-18.8 | Chat pop-ups over the video | C-18.8 | ✅ | `ui/ScreenView.tsx` (`ChatPops`), `ui/styles.css` (`.chat-pops`) | Bottom right with the notices, also in fullscreen (above the bars while they show); text clamped to 3 lines; a GIF on its own with the name on it; 3 at once, 6 s (GIF 8 s); click opens the chat. e2e (pops up while the chat is out of view; none while it is in view) |
| WEB-18.9 | Mute someone's pop-ups, only for you | C-18.9 | ✅ | `core/quiet.ts`, `ui/Viewers.tsx` ("Only for you"), `ui/Chat.tsx`, `ChatPops` | From the viewers menu, the pop-up's mute button, or a message's "Mute pop-ups"; kept per screen in `localStorage`, never sent; marked "pop-ups muted". Unit, e2e |
| WEB-18.10 | Hide someone's chat, only for you | C-18.10 | ✅ | `core/quiet.ts`, `ui/Chat.tsx`, `ui/Viewers.tsx` | Messages, GIFs and reactions not shown, no unread count, "N messages from people you hid" with Show them (also for people who have left); "Show their chat" in the viewers menu. Unit, e2e |
| WEB-18.3.3 | Any single emoji as a reaction (`react.emoji`), from a picker | C-18.3.3 | ✅ |  | Added 2026-12-13 from the master roadmap; see its Web notes |
| WEB-18.3.4 | Quick bar: the eight most used reactions | C-18.3.4 | ✅ |  | Added 2026-12-13 from the master roadmap; see its Web notes |

## WEB-19. Notices, errors and resilience

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-19.1 | Plain-language text for every error code | C-19.1 | ✅ | `ui/common.tsx:37-62` | `describeError` covers every code |
| WEB-19.2 | Kicked, banned, closed or replaced: back to the lobby with the reason | C-19.2 | ✅ | `ui/App.tsx:200-208` | Back to the lobby with the reason; UI: manual |
| WEB-19.3 | Reconnecting indicator, visible everywhere | C-19.3 | ✅ | `ui/ScreenView.tsx:191-195` | "Reconnecting…" badge in the top bar, which is inside the fullscreen stage; UI: manual |
| WEB-19.4 | Errors and notices stay long enough to read | C-19.4 | ✅ | `ui/ScreenView.tsx:55-59,307-313` | Toasts for 5 s, at most 4; UI: manual |
| WEB-19.5 | `update_required` tells people to update | C-19.5 | ✅ | `ui/common.tsx:53-54` | "Reload the page" |
| WEB-19.6 | Form errors shown where the form is | C-19.6 | ✅ | `ui/App.tsx:298-379`, `ui/Lobby.tsx:290-398` | Create, join, name and password dialogs; UI: manual |
| WEB-19.7 | Progress for slow actions | C-19.7 | ✅ | `ui/App.tsx:265-271`, `player/controller.ts:175` | Busy dialog; "Reading n of m: name"; UI: manual |
| WEB-19.8 | Diagnostics log anyone can save | C-19.8 | ✅ | `core/diag.ts`, `ui/Settings.tsx` | "Download diagnostics" in Screen settings (viewers too): the last 3000 anchors, commands, clock syncs, sync zones, player actions and video events, as text; nothing uploaded, no file names. Unit and e2e; checked by code review and tests on 2026-12-01, not by hand; fixed in the review: the host's log held the names of files it added |

## WEB-20. Builds, distribution and updates

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-20.1 | Release packages | C-20.1 | ✅ | `wrangler.jsonc`, `vite.config.ts` | `vite build` served by the `kino-web` static-assets Worker (SPA fallback) |
| WEB-20.2 | Release pipeline in each repo's CI | C-20.2 | ✅ | `README.md` (Deploy), `.node-version`, `vite.config.ts` | Cloudflare Workers Builds on push to `main`: `npm run check && npm run build`, then `npx wrangler deploy`; the commit from `WORKERS_CI_COMMIT_SHA`. Connected in the dashboard by the owner; not yet seen running. No manual deploys (`npm run deploy` for emergencies only) |
| WEB-20.4 | Update notice | C-20.4 | ✅ | `core/version.ts` (`watchForUpdates`), `vite.config.ts` (`version.json`), `ui/App.tsx` | Every 10 min and when the tab is shown, `/version.json` (no-store) is compared with the built-in commit; a bar offers Reload or Later and never reloads by itself; in a screen the reload rejoins it. Unit, e2e |
| WEB-20.6 | Bundled theatre list matches `servers.json` | C-20.6 | ✅ | `core/net.ts:23-26` | Aurora and Nova |
| WEB-20.7 | About: version, licence, credits, privacy | C-20.7 | ✅ | `ui/About.tsx` | From the lobby footer: version, deployed commit (linked) and build date, GPL-3.0-or-later, source, changelog, credits, what stays on the device and what is shared. e2e |
| WEB-20.8 | Production defaults: only media, controls and interactions on by default | C-20.8 | ✅ | `core/release.ts` (`PRODUCTION_DEFAULTS`), `ui/ScreenView.tsx` | From 2026-12-07 (owner): `PRODUCTION_DEFAULTS` is true, so the drift and speed numbers are off until turned on in Picture and sound; a saved choice is kept. Unit-tested; the browser test checks the default and turns them on; not by hand |
| WEB-20.P1 | Hosting: `kino-web` static-assets Worker, SPA fallback | Platform-only (C-20.1) | ✅ | `wrangler.jsonc` | Free plan; `/join` links on the directory offer it |
| WEB-20.P2 | Content-Security-Policy and security headers | Platform-only | ✅ | `public/_headers` | `default-src 'self'`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`; must change for WEB-14.P1 |
| WEB-20.P3 | Cache policy: hashed assets immutable for a year | Platform-only | ✅ | `public/_headers` |  |
| WEB-20.P4 | Installable app (PWA): manifest, icons, app-shell service worker | Platform-only | ⬜ |  | Offline shows "You're offline"; nothing else is cached (screens need the network) |
| WEB-20.P5 | Browser support matrix, documented and checked | Platform-only | ⬜ | `README.md` | Chrome, Edge, Firefox, Safari (current and previous major), desktop and mobile; codec notes per browser |

## WEB-21. Quality and the cross-platform test

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-21.2 | Client core unit tests in CI | C-21.2 | ✅ | `test/` | Vitest: sync, matching, invites, lobby, directory |
| WEB-21.3 | Live tests against a real theatre in CI | C-21.3 | ✅ | `test/live.test.ts`, `.github/workflows/ci.yml` | CI starts `wrangler dev` from the main repo and sets `KINO_THEATRE` |
| WEB-21.4 | Browser end-to-end test in CI | C-21.4 | ✅ | `scripts/e2e.mjs` | Chrome only (WEB-21.P1) |
| WEB-21.5 | UI test suite per client | C-21.5 | 🟨 | `scripts/e2e.mjs` | e2e covers create, open, join, play, seek, pause and leave only |
| WEB-21.6 | Release test checklist per platform | C-21.6 | 🟨 | `RELEASE-CHECKLIST.md` | Written (open, screens, playback and a 5-minute sync check, chat, subtitles, YouTube, leave) with a record table; not yet run for a deployment |
| WEB-21.7 | Cross-platform sync test | C-21.7 | ⬜ |  | Sub-tasks below |
| WEB-21.7.1 | Test plan and matrix | C-21.7.1 | ✅ |  |  |
| WEB-21.7.2 | Windows and Web in one screen: sync | C-21.7.2 | 🟨 | `scripts/cross-sync.mjs` | Run on 2026-12-04 against Aurora (`scripts/cross-sync.mjs`): a web host with a Windows and a web viewer, and a Windows host with two web viewers, on one PC. After play, seek and pause every viewer was within 100 ms in under 1 s (paused: 0–1 ms); joiners within 14 s; a 1.5 s knock on the Windows viewer recovered by rate alone in 44.2 s (limit 45 s). Missing: the 30-minute run (within 80 ms), drift readouts compared across platforms, the reverse knock (a web viewer), other browsers and networks |
| WEB-21.7.3 | Roles, permissions and moderation across platforms | C-21.7.3 | ⬜ |  |  |
| WEB-21.7.4 | Chat, GIFs and reactions across platforms | C-21.7.4 | ⬜ |  |  |
| WEB-21.7.5 | Shared subtitles across platforms | C-21.7.5 | ⬜ |  |  |
| WEB-21.7.6 | YouTube across platforms | C-21.7.6 | ⬜ |  | Needs C-14.5 on the web |
| WEB-21.7.7 | Handover across platforms | C-21.7.7 | ⬜ |  |  |
| WEB-21.7.8 | Network faults across platforms | C-21.7.8 | ⬜ |  |  |
| WEB-21.7.9 | Every platform in the same screen | C-21.7.9 | ⬜ |  | The gate for Phase 23 |
| WEB-21.7.10 | Automated Windows + Web live test | C-21.7.10 | ✅ | `scripts/cross-sync.mjs` | `node scripts/cross-sync.mjs [app] [theatre] [workDir]` starts Kino for Windows (`KINO_WINDOWS_EXE`) and headless browsers; positions compared on this PC's clock (Windows `--synclog` `unix_ms`). Passed on 2026-12-04 |
| WEB-21.8 | Soak and scale | C-21.8 | ⬜ |  | 25 viewers, 3 hours |
| WEB-21.P1 | Browser test on Firefox and WebKit too | Platform-only (C-21.4) | ⬜ | `scripts/e2e.mjs` | Playwright's `firefox` and `webkit`; the generated clip needs a VP8 decoder in each |
| WEB-21.7.11 | Cross job with headless bots | C-21.7.11 | ⬜ |  | Added 2026-12-13 from the master roadmap; see its Web notes |

## WEB-22. Later / to be planned

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-22.1 | User-added theatres | C-22.1 | ⏸ |  |  |
| WEB-22.3 | Compact binary encoding | C-22.3 | ⏸ |  | Only if budgets require it |
| WEB-22.4 | Own YouTube player | C-22.4 | ⏸ |  | **Not yet planned**, and not feasible in a browser (CORS, IP-bound stream URLs; would need Kino to proxy video). The web plan is the official IFrame player (WEB-14.5) |

## WEB-23. Layout and Design Language rework (gated)

**Gated.** Nothing here starts until the master roadmap's Phase 23 gate passes (every feature complete and tested on Windows, Web, Android and Linux). The common tasks are specified in the master; the platform-only tasks are specified below the table.

| ID | Task | Common | Status | Where | Tests / notes |
|---|---|---|---|---|---|
| WEB-23.0 | Gate check | C-23.0 | ⬜ |  | Record the date and the commit of every repo when the gate passes |
| WEB-23.1 | UI/UX audit of every current screen | C-23.1 | ⬜ |  |  |
| WEB-23.1.1 | Screen inventory with screenshots | C-23.1.1 | 🟨 | `scripts/screens.mjs` | Before and after shots in `kino/design/audit/`; 15 surfaces, desktop and phone, dark and light |
| WEB-23.1.2 | Heuristic review with severities | C-23.1.2 | ⬜ |  |  |
| WEB-23.1.3 | Accessibility audit (automated and manual) | C-23.1.3 | ⬜ |  |  |
| WEB-23.1.4 | Cross-platform consistency audit | C-23.1.4 | ⬜ |  |  |
| WEB-23.1.5 | Task-time baseline for the core tasks | C-23.1.5 | ⬜ |  |  |
| WEB-23.3 | Design language and tokens | C-23.3 | 🟨 | `ui/tokens.css` (generated) | Columns = tokens wired into that platform |
| WEB-23.3.1 | Colour: the original Kino's ("Trinity"), light and dark | C-23.3.1 | 🟨 | `ui/tokens.css`, `ui/theme.ts` | Every M3 role, dark by default, light from the system or the lobby's theme button. Missing: the automated contrast check; checked by tests and screenshots on 2026-12-04, not by hand |
| WEB-23.3.2 | Typography | C-23.3.2 | 🟨 | `ui/fonts/`, `ui/tokens.css` | Lexend (self-hosted, metric-matched fallback) and the M3 type scale; not every text uses the scale yet |
| WEB-23.3.3 | Spacing and sizing | C-23.3.3 | ⬜ |  |  |
| WEB-23.3.4 | Corner radius | C-23.3.4 | 🟨 |  | M3 corner scale tokens |
| WEB-23.3.5 | Elevation | C-23.3.5 | ⬜ |  |  |
| WEB-23.3.6 | Motion | C-23.3.6 | 🟨 |  | M3 Expressive spring curves; reduced motion respected |
| WEB-23.3.7 | Token pipeline (one source, generated per platform) | C-23.3.7 | 🟨 | `kino/design/build.mjs` | Not yet checked in CI |
| WEB-23.4 | Iconography and app icon | C-23.4 | 🟨 | `ui/icons.generated.ts`, `scripts/make-icons.mjs` | Material Symbols Rounded (owner, 2026-12-04), 57 icons; the original Kino's logo as favicon and app icon. Missing: emoji and text symbols still used in places |
| WEB-23.5 | Component library specification | C-23.5 | ⬜ |  | Sub-tasks C-23.5.1 to C-23.5.18 below |
| WEB-23.6 | Layouts per form factor | C-23.6 | ⬜ |  |  |
| WEB-23.6.2 | Responsive browser | C-23.6.2 | 🟨 |  | M3 compact below 840 px; other breakpoints and container queries not yet |
| WEB-23.6.3 | Phone | C-23.6.3 | ⬜ |  | = phone browsers |
| WEB-23.6.4 | Tablet | C-23.6.4 | ⬜ |  | = tablet browsers |
| WEB-23.7 | Screen-by-screen redesign | C-23.7 | 🟨 |  | First pass: lobby, screen view, controls, rail and side panel; blind UI review 1 fixes (light-dismiss popovers, phone sheets, chat box on phones, contrast, one settings entry); inner panels and dialogs not yet relaid out; checked by tests and screenshots on 2026-12-04, not by hand |
| WEB-23.8 | Accessibility, WCAG 2.2 AA | C-23.8 | ⬜ |  |  |
| WEB-23.9 | Localisation readiness | C-23.9 | ⬜ |  |  |
| WEB-23.10 | Per-platform implementation | C-23.10 | 🟨 |  | Material 3 Expressive, like the website (owner, 2026-12-03); includes the side panel relayout and a collapsible panel (C-23.7.6 to C-23.7.9) |
| WEB-23.11 | Visual regression testing | C-23.11 | ⬜ |  |  |
| WEB-23.12 | Usability testing | C-23.12 | ⬜ |  |  |
| WEB-23.13 | Rollout | C-23.13 | ⬜ |  |  |
| WEB-23.P1 | CSS tokens generated from `design/tokens.json`; theme choice | C-23.10.2 | ✅ | `ui/tokens.css`, `ui/theme.ts`, `ui/styles.css` | Generated from `kino/design/build.mjs`; theme choice in the lobby (system, light, dark), stored as `kino.theme`; checked by tests and screenshots on 2026-12-04, not by hand |
| WEB-23.P2 | Icons: Material Symbols instead of emoji | C-23.4 | 🟨 | `ui/*.tsx` | Generated paths (`scripts/make-icons.mjs`); some emoji and text symbols remain |
| WEB-23.P3 | Component library in React, with a development-only gallery | C-23.5 | ⬜ | `ui/` |  |
| WEB-23.P4 | Responsive layouts | C-23.6.2 to C-23.6.4 | 🟨 | `ui/styles.css` | 840 px (M3 compact) and 600 px; more to do |
| WEB-23.P5 | Touch: targets, gestures and bottom sheets | C-23.6.3 | ⬜ |  |  |
| WEB-23.P6 | Accessibility in the browser | C-23.8 | ⬜ | `ui/common.tsx:9-25`, `ui/ScreenView.tsx:328-335` |  |
| WEB-23.P7 | Localisation: message catalogues | C-23.9 | ⬜ |  |  |
| WEB-23.P8 | Performance budget | C-23.10.2 | ⬜ |  |  |
| WEB-23.P9 | Installable-app surfaces | C-23.10.2 | ⬜ |  | If WEB-20.P4 is done |
| WEB-23.P10 | Screenshot and accessibility tests in CI | C-23.11.1, C-23.11.5 | ⬜ |  |  |
| WEB-23.P11 | Preview deployment and rollout | C-23.13 | ⬜ | `wrangler.jsonc` |  |

### WEB-23 platform tasks in detail

- **WEB-23.P1 CSS tokens and theme choice.** Custom properties generated from `design/tokens.json` (C-23.3.7) replace
  the hand-written ones in `ui/styles.css`; a Follow system / Light / Dark choice stored locally; `color-scheme` set to
  match; `forced-colors: active` and `prefers-contrast: more` handled. AC: no colour literal left in `ui/` outside the
  generated file.
- **WEB-23.P2 Icons.** One inline SVG sprite (Fluent System Icons, MIT), `currentColor`, sizes 16/20/24; every button
  now showing ⏮ ⏭ ▶ ⏸ 🔇 🔊 ⛶ 🔒 📁 ✕ ↑ ↻ ＋ 👤 uses it. AC: C-23.4 AC 1–3.
- **WEB-23.P3 Components.** Every C-23.5 component in `ui/components/`, accessible by default (native elements first;
  dialogs on `<dialog>` with focus trap and return), and a `/__gallery` route compiled only in development builds.
- **WEB-23.P4 Responsive layouts.** C-23.6.2 to C-23.6.4 with container queries; `dvh` units; safe-area insets;
  phone landscape is immersive video with the panel as a drawer; no horizontal scroll at 320 px or at 400% zoom.
- **WEB-23.P5 Touch.** 44×44 px targets; the C-23.6.3 gestures (permission-aware); bottom sheets for menus on phones;
  no hover-only information.
- **WEB-23.P6 Accessibility.** Tabs with `role="tab"`, `aria-selected` and arrow keys; roving tab index in lists;
  live regions for chat (polite) and hold or ready prompts; a "Skip to player" link; `:focus-visible` rings; reduced
  motion honoured; screen-reader passes with VoiceOver (macOS, iOS) and NVDA (Chrome, Firefox).
- **WEB-23.P7 Localisation.** ICU MessageFormat catalogues (`messages/en-GB.json`), `lang` and `dir` on `<html>`,
  `Intl` for numbers and times, a pseudo-locale in development.
- **WEB-23.P8 Performance budget.** First-load JavaScript at most 200 KB gzipped (heavy parts such as the GIF picker,
  subtitle renderer and remuxer load on demand); Largest Contentful Paint ≤ 2.5 s and Interaction to Next Paint
  ≤ 200 ms on a mid-range phone over 4G; Cumulative Layout Shift ≤ 0.1; the 250 ms sync tick causes no React re-render
  of anything but the readout and the seek bar.
- **WEB-23.P9 Installable-app surfaces.** Manifest icons (192, 512, maskable) from C-23.4; `theme-color` per theme;
  splash colours from the tokens.
- **WEB-23.P10 Tests.** Playwright screenshots of every screen at 360, 768, 1280 and 1920 px, light and dark, reduced
  motion (C-23.11.1); axe-core with zero serious or critical findings (C-23.11.5); both run in CI.
- **WEB-23.P11 Rollout.** A `kino-web-next` static-assets Worker deployed from a branch for the preview (C-23.13.1);
  the switch is a normal deploy of `main`; the previous build stays one command away (C-23.13.5).


## Old README section 18 → new IDs

| Old | What | Now |
|---|---|---|
| 18.1 | Repo, tooling, CI | WEB-0.1, WEB-0.7 (🟨, no linter: WEB-0.P1), WEB-0.8 |
| 18.2 | Hosting | WEB-20.1, WEB-20.P1, WEB-20.P2, WEB-20.P3 |
| 18.3 | Protocol client and theatres | WEB-2.2, WEB-4.1, WEB-4.2, WEB-3.7 |
| 18.4 | Clock sync and sync engine | WEB-11.2 to WEB-11.18 |
| 18.5 | Video player | WEB-12.1, WEB-12.2, WEB-13.1, WEB-13.6, WEB-14.2 |
| 18.6 | Lobby, create, join, invites | WEB-4.6, WEB-5.2, WEB-6.3, WEB-6.5, WEB-6.6, WEB-6.12 |
| 18.7 | Playlist and file matching | WEB-13.12 to WEB-13.18 |
| 18.8 | YouTube | WEB-14.5 to WEB-14.10, WEB-14.P1 |
| 18.9 | Chat, GIFs, reactions | WEB-18.1 to WEB-18.7 |
| 18.10 | Roles, moderation, settings | WEB-5.11, WEB-7.x, WEB-8.x, WEB-9.x |
| 18.11 | Subtitles | WEB-17.x, WEB-17.P1 |
| 18.12 | Picture, sound, shortcuts | WEB-11.20, WEB-12.4 to WEB-12.7, WEB-16.x |
| 18.13 | Formats beyond the browser | WEB-15.2 to WEB-15.5 |

## Later / to be planned

The master's C-22.4 "Own YouTube player" (⏸, not yet planned) appears above as WEB-22.4. For the web the plan stays
the official YouTube IFrame player with Kino's own controls (WEB-14.5); a Kino-owned player isn't feasible in a browser.

## Changelog of this roadmap

- 2026-11-25: first version, generated from the master roadmap after a full audit of the code and tests at `298c94b`.
- 2026-11-25: order-of-work step 1 ("stop harming others' screens"): WEB-3.7 ✅, WEB-4.11 ✅; WEB-4.3, WEB-4.4, WEB-11.P1, WEB-12.10 and WEB-14.8 to 🟨 (implemented and tested automatically; the notes say what is left). Theatre fix found on the way: closes without a code are now answered with 1000, so clients no longer wait about 10 s for the closing handshake.
- 2026-11-25: step 1 checked by hand (media keys, 30 minutes in a hidden tab): WEB-11.P1 ✅, WEB-12.10 ✅. Step 2 (chat, reactions, GIFs, system messages): WEB-18.1 to WEB-18.7 implemented with automated browser tests; 🟨 until checked by hand.
- 2026-11-25: chat checked by hand (WEB-18.1 to WEB-18.6 ✅; WEB-18.7 waits for moderation). Step 3 (running a screen: settings, close, ready check, personal offset, invite panel, pasted links): implemented with unit and browser tests; 🟨 until checked by hand.
- 2026-11-25: step 4 (people: viewer menu, mute, kick, ban, roles page, role assignment, overrides, co-hosts, handing over, device icons, ping bands): implemented with unit, live and browser tests; WEB-8.10 and WEB-9.5 ✅, the rest 🟨 until checked by hand.
- 2026-11-26: checked by hand: screen settings (WEB-5.11, WEB-5.11.1 to WEB-5.11.5, WEB-5.11.7), personal offset (WEB-11.20) and chat mute (WEB-9.1, WEB-18.7) ✅. A mixed-platform sync report is under "Open bug reports". New: WEB-14.11 (a link that won't play says why; the failed links in the hand check answered 403) and WEB-19.8 (diagnostics download), both 🟨. WEB-12.7: a double-click on the picture no longer sends play and pause, and Space on a focused button no longer toggles twice.
- 2026-12-01: the owner moved the player controls ahead (new step 5). Done now: fullscreen controls fade with the pointer (WEB-12.13) and every keyboard shortcut with the Windows rules (WEB-12.7), both 🟨 until checked by hand. New: WEB-12.12 (layout, ⬜), WEB-12.13, WEB-12.14 (click and double-click, 🟨).
- 2026-12-01: the owner can't check by hand for now and asked for the pending checks to be verified in code. A review of
  every pending row against its acceptance criteria passed 34 rows on code and tests (✅, marked "not by hand");
  it found and fixed: typed codes kept spaces and dropped the letter s (WEB-6.2); refused role saves didn't show on the
  roles page (WEB-8.5); the link button needed `playlist.add` (WEB-8.9); the host's diagnostics held the names of
  files it added (WEB-19.8); the address bar kept the old code after a new one (WEB-6.10); shortcuts fired under open
  dialogs; a double-click on a banner toggled fullscreen; a server without HEAD was called a refusal (WEB-14.11);
  fullscreen overlays sat under the bars and a pause didn't bring them back (WEB-12.13); and, in the theatre, saving a
  viewer's overrides was refused when it kept an allow the editor couldn't grant (WEB-8.7). A held seek key lost a
  press when an anchor arrived between presses (fixed on Windows too).
- 2026-12-01: the Windows player layout on the web (WEB-12.12, 🟨) with the same Fluent System Icons (WEB-23.4, 🟨).
- 2026-12-01: step 6 (playlist parity): Match my files and the reload note ✅; folders, Move down and drag, Open now, link durations (client side) 🟨.
- 2026-12-01: the sync fix (one timeline, WEB-11.15) and step 7: YouTube plays in the browser (WEB-14.P1, WEB-14.5 to WEB-14.10 ✅).
- 2026-12-01: step 8 (subtitles): load, share, download, the chat announcement and Kino's own renderer ✅; same-named files, formats (ASS styling dropped), Stop sharing, choice, offset and style 🟨; embedded tracks ⬜.
- 2026-12-13: statuses synced with the master roadmap: 24 statuses changed; WEB-12.15, 12.16, 14.12, 14.13, 16.9 (Windows features not yet on the web), 18.3.3, 18.3.4 and 21.7.11 added. Their notes are in the master's Web column.
