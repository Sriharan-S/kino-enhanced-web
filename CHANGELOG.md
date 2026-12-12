# Changelog

Kino for the web is deployed continuously to <https://app.kino.sriharan.me>. Each entry is a production deployment
that changes behaviour (C-0.11); the version in `package.json` moves with larger steps. The deployed commit is in
About (lobby footer) and in `/version.json`.

## Unreleased

- **Google Drive and similar links:** a direct link whose server allows other sites to read it (Google Drive's
  download links, for example) now plays: Kino loads it the way those servers allow, where before the browser blocked
  it. Such a link to an MKV file is rewrapped in Firefox and Safari as a local MKV is, and Kino names a codec it can't
  play (Dolby Digital sound, for example, plays without sound and Kino says so). A link that answers "HEAD" with an
  empty web page, as Drive does, is no longer taken for a web page.
- **Link names:** a link added to the playlist (with Add or Open now), or played alone, is named after the file its
  server names, so a Drive link shows the film's file name instead of "download". Without one, the end of the link's
  address is used, then the site's name. Played alone, the top bar shows the name instead of the whole link.
- **Any emoji as a reaction:** with an updated theatre, the reaction bar in the Chat tab has a **More reactions**
  button that opens an emoji picker: search by name, browse by category, pick a skin tone. The bar itself now shows the
  8 reactions you use most (most used first), filled up with the usual eight, remembered on this device. Reactions
  with any emoji from others show over the video as before.
- **Click on the video no longer plays or pauses:** a single click or tap on the picture does nothing now; play and
  pause with the play button, Space, K or the media keys. A double-click or double tap still toggles fullscreen, and in
  fullscreen a click or tap still brings hidden controls back.
- **Chat pop-ups at the bottom right:** others' messages now pop up at the bottom right of the video, under any
  notices in the same corner (before, the bottom left). In fullscreen a new pop-up makes the edge of the screen glow in
  the sender's colour, pulsing twice and fading out within 2 seconds, so it is noticed; a new message restarts it.
  With reduced motion the edge just shows briefly. The pop-ups themselves look the same as outside fullscreen.
- **Chapter marks:** the seek bar shows a small mark at each chapter of a file that has chapters (MKV files, and MP4
  files with chapters as most tools write them), and hovering over the bar shows the chapter's name next to the time,
  as in Kino for Windows.
- **MKV files in more browsers:** in browsers that can't open MKV files themselves (Firefox, Safari), Kino now
  rewraps them as it plays, without converting the picture or sound, when the video is H.264, HEVC (where the
  browser plays HEVC) or AV1 and the audio is AAC, Opus or MP3. Seeking works as usual. In Chrome and Edge, an MKV
  whose first audio track can't play here (DTS, for example) now plays another of its audio tracks that can. Files
  with only Dolby or DTS sound still play without sound, and Kino says so.
- **Subtitles inside MKV files:** the Subtitles panel lists a file's own text subtitle tracks as "In the file:
  *language*" (SRT, ASS/SSA and WebVTT tracks). The file is read for them in the background, with progress shown.
  A track the file marks as forced or default is shown until you choose something else, as in Kino for Windows.
- **More subtitle settings, as in Kino for Windows:** under Subtitles you can now pick the font, the colour (white,
  yellow, cyan, green or pink), the outline's width and colour, the background box's opacity, and the position (from
  the top of the picture to the bottom). The timing has − and + buttons for 0.1 s steps, and is greyed out until a
  subtitle file is chosen. Your earlier size, colour and box settings carry over.
- **Subtitle files in older encodings:** SRT and other subtitle files that aren't UTF-8 (for example Windows-1252, or
  UTF-16 with a byte-order mark) now show their accents and quotes correctly. Vector drawings in ASS files no longer
  show up as numbers.
- **Touch screens:** on a phone or tablet, a tap on the video plays or pauses for everyone (if your role allows it),
  as a click does; a double tap goes fullscreen (or back) without playing or pausing; and in fullscreen, a tap while
  the controls are hidden just brings them back. Double-tapping the video no longer zooms the page. The mouse works as
  before.
- **Fresher theatre choice when creating a screen:** if the theatres were last checked over a minute ago, Kino checks
  them again before creating, so **Automatic** picks the one that is fastest now. The lobby's refresh button (which
  checks the theatres and reloads the screens) is greyed out while it runs, so a second press doesn't ask twice.
- **Change your name while watching:** in Viewers, your own row has **Change name…**. Everyone sees the new name at
  once, and chat says "*old name* is now called *new name*". Messages you sent before keep the name they were sent
  with. You can change it up to 5 times a minute. (Needs an up-to-date theatre; on older ones the new name applies
  from the next screen you join, as before.)
- **What's playing, in the lobby (host's choice):** screen settings has **Show what's playing in the lobby**. It's
  off by default. When it's on and the screen is public, the screen's card in the lobby says "Now playing: *title*",
  and searching the lobby finds it too. Private screens never show it.
- **Only people allowed to invite see the code:** the **Invite…** button, the code, the links and **New code** show
  only for the host, co-hosts and anyone whose role allows inviting. After a new code, only they get it. Everyone else
  stays connected (and reconnects as usual), but can't pass on the new code.
- **No more strip beside the video:** Viewers, Playlist and Chat are now icons in the player's controls, just left of
  the audio, subtitle and fullscreen buttons behind a thin divider, with their counts (unread chat in the accent colour). One opens the side panel on it; the panel's ✕ closes it, and
  the video takes the whole width. On narrow screens the tab row under the video stays as it was.
- **New chat pop-ups:** messages over the video now sit at the bottom left, each with the person's initial in their
  colour and their name (in the same colour) above the message or GIF, on a flat dark bubble. The mute button is now an
  icon that shows only while the pointer is near the pop-ups. Clicking a pop-up opens the chat (and leaves fullscreen).
  The colours are the same in every Kino app.
- **YouTube stays closer in sync:** YouTube can't change speed, so a drift between 0.5 and 1.5 s used to stay ("Catching
  up") until it grew past 1.5 s. Now a drift that stays over 0.5 s for 6 s gets one seek (as in Kino for Windows and
  Android).
- **Fixed: turning on YouTube's controls (to change the quality)** said "This YouTube link isn't valid" and covered the
  video, so nothing could be clicked. Kino asked the new player to seek and play before YouTube had taken the video
  (YouTube answers that with an error, then plays anyway). Seeks and play now wait until the video is cued, the sync
  engine resumes it on the shared timeline, and a YouTube error counts only if the video doesn't get ready within 2 s.
- **GIF search without your own key:** search uses Kino's GIPHY key, kept as a secret on the app's server
  (`/api/gifs`); the browser never sees it. The "API key" setting is gone, and a key saved before is forgotten. Without
  the secret (the dev server, a fork) the picker says GIF search isn't available; pasted GIF links still work.
- **Fixed: a connection that dropped in the second after joining** left the screen looking joined but offline, with no
  reconnect; it now reconnects (or, if the theatre ended it, the join says why).
- **Sync numbers off by default:** the drift and speed under the video show only after you turn on "Show sync
  details" in Picture and sound (as in Kino for Windows 0.2.0); a choice you made before is kept.
- **New address: <https://app.kino.sriharan.me>.** Invite links are now `https://kino.sriharan.me/join#…` (the Kino
  site); links to the old addresses still open. The theatre list comes from kino.sriharan.me, then from its old
  address. Your name and screens are kept per address, so the new address starts fresh.

## 2026-12-07

- **No gradients:** the play button, the seek bar, the lobby headline and "Create a screen" are in the brand's
  primary colour; the lobby's coloured wash is gone; the fullscreen bars sit on a flat dark scrim.
- **Deployed from GitHub:** every push to `main` now deploys through Cloudflare's builds, after the checks pass.
- **Player polish from a design review:** Picture and sound and Subtitles close with Esc or a click elsewhere, so
  only one is open at a time (they no longer pile up or stay under a dialog); on phones they open as a sheet from the
  bottom. Picture and sound has a title, tidier controls and the ±50 ms buttons under their slider. On phones the chat
  box stays on screen and the "Pick something to watch" card fits. The ready check's count is readable and your answer
  shows a check. A play button you can't use says why. Viewer and playlist counts sit beside the rail labels; only
  unread chat is a red badge. Screen settings are on the top bar's gear only, which everyone now has (read-only
  without permission). The host is shown in the brand purple, not red. Touch screens get 48 px controls.
- **New look (Material 3 Expressive, the original Kino's brand):** its logo, colours and the Lexend typeface; dark
  by default, with a theme button in the lobby (system, light, dark). The lobby has a headline, a "Start a screen"
  and a "Join one" card, a search bar and filter chips. In a screen, a room pill in the middle of the top bar shows the
  screen, its viewers, the ping and the theatre; a navigation rail at the right (Viewers, Playlist, Chat, with
  counts) switches the side panel, which can now be folded. Icons are Material Symbols. On phones the rail becomes a
  navigation bar under the video.
- **Watch alone:** play a file or a link without joining a screen. In the lobby: "Watch alone: Open a file · Play a
  link", or drop a file anywhere on the lobby. It plays at once in the usual player, with picture settings, volume,
  your own subtitles, fullscreen, shortcuts and the media keys; the top bar shows the file name and "Not in a screen",
  and Previous and Next are off. A file you watched before starts where you left it ("Resumed at m:ss · Home
  restarts"), also if you left it in a screen. **Lobby** goes back to the lobby and pauses it ("Playing alone: … ·
  Back to video · Close"). Creating a screen then makes the file its first item; joining a screen that already has a
  playlist only matches it as your copy. YouTube links play only in a screen.

## 2026-12-03

- **Fixes found while writing the wiki reference:**
  - The diagnostics log no longer contains names, chat text or GIF titles (the same rule as Windows).
  - `.ssa` subtitles shared from Windows now show (read as ASS).
  - Opening Screen settings, Invite, Roles or Add a link in fullscreen leaves fullscreen, so the dialog is visible.
  - Files dropped anywhere on the screen (the side panel too) are taken, instead of the browser opening the file and
    leaving the screen; a lone subtitle file is no longer taken as your copy of the video; the drop hint counts files.
  - Enter in "Add a link" adds the link; "Open now" only when clicked.
  - Reactions rise from above the fullscreen bar while it shows; at most 3 notices at once.
  - After a failed reconnect the lobby says so in a sentence instead of the raw reason.
  - A viewer status from a newer theatre shows as "in sync" instead of breaking the viewers list.
  - Notices at the bottom of the video stack instead of overlapping (resume offer, format warning, length mismatch).
  - In fullscreen the bars stay while the Subtitles panel is open; the Subtitles and YouTube-controls buttons show
    when they are on.
  - Adding files no longer skips a file just because it is about as long as an item with no copy here (another
    episode); only a file with the same name counts as already on the playlist.
  - Lobby: clicking a listed screen that can't be looked up says why; "Automatic" in Create waits for the theatre
    checks instead of picking the first theatre, which may be down.
- **Network changes:** when a clock re-sync sees the ping time jump (over 1.5 × and 20 ms more), the clock is measured
  again fully at once instead of being nudged by the slower samples.
- **Show sync details** (Picture and sound): turn the drift and speed numbers under the video off or on; remembered on
  this device. They stay on by default for now.
- **Chat pop-ups:** while the chat isn't in view (another tab, or fullscreen), others' messages and GIFs pop up over the
  bottom right of the video for a few seconds (a GIF on its own, with the sender's name on it); click one to open the chat.
- **Mute or hide someone, only for you:** from the viewers list, a pop-up or a message. Muted: no pop-ups, their
  messages stay in the chat. Hidden: their messages, GIFs and reactions aren't shown, and the viewers list shows them
  again. Nothing is sent.
- **Change copy…:** a playlist item that already has a file can be given a different one (the button is now labelled).
- **About:** version, deployed commit, licence, source, credits, and what stays on this device and what is shared.
- **Update notice:** when a newer build is deployed while Kino is open, a bar offers "Reload" (it never reloads by
  itself; in a screen, the reload rejoins it).
- **Formats:** when a file is added, matched or chosen, Kino reads its header and says at once, by name, what this
  browser can't play ("This file's audio is DTS, which this browser can't decode…"), with what to do instead. AVI,
  MPEG-TS, WMV and FLV are named as containers browsers can't open. The warning stays until dismissed.
- **Picture and sound:** zoom (50–400%) with pan, aspect ratio, fit mode; remembered as defaults or for one file
  ("Remember for this file only", "Reset to defaults"). Volume is remembered on this device.
- **Display:** kept awake while the screen plays (files, links and YouTube).
- **Resume:** where you left each file or link is kept on this device; when an item you watched before starts and
  you may seek, Kino offers "Resume from m:ss" (it never moves the screen by itself).
- **Tabs:** joining a screen while another tab of this browser is in one asks first (one browser is one viewer).
- **Blocked storage:** the lobby says when the browser blocks site data, so Kino can't remember you.
- **Back and forward:** a page the browser restores from its cache starts again and rejoins its screen.
- Diagnostics mark position jumps the player made by itself (`JUMP`).
- YouTube's own controls can be shown (the gear button on the bar) to pick the quality and captions.
- Fixed: an early pause on a YouTube item no longer throws before YouTube's player is ready.

## 2026-12-01

- **Player layout as on Windows:** title and screen line on top; seek bar with hh:mm:ss and a preview of the time under
  the pointer; Fluent icon buttons; fullscreen controls and the pointer fade after 3 s; every keyboard shortcut.
- **Playlist:** add a folder, Match my files, Move down and drag to reorder, Open now for a file or link.
- **YouTube:** YouTube items play in sync in the official YouTube player (no speed changes; seeks past 1.5 s).
- **Subtitles:** SRT, WebVTT and ASS/SSA; share with the screen, pick a shared file, timing and look per device.
- **One timeline:** the host follows the shared timeline like everyone else; "catching up" shows only from 0.5 s.
- A link added without a length gets it from the host's player, so the screen can end it.

## 2026-11-26

- Diagnostics download (Screen settings), clearer reasons when a link won't play.
- Fixed: a double-click on the picture sent play and pause; Space on a focused button could toggle twice.

## 0.1.0 (2026-11-25)

First version: lobby, create and join (codes, invite links, passwords), the sync engine (the same algorithm and tests
as Windows), the HTML5 player for local files and links, playlist and file matching, chat with reactions and GIFs,
screen settings and ready checks, viewers, co-hosts, roles and moderation, media keys and background tabs.
