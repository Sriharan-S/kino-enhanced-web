# Release test checklist (web)

The manual part of a deployment that changes behaviour (C-21.6): what the browser test (`scripts/e2e.mjs`) can't see.
Run it on <https://app.kino.sriharan.me> after deploying, then add a row to the record at the end. A second
device in the same screen is needed for the sync and chat checks: another browser profile, or the Windows app.

Use test media, not personal files. Tick a box only after seeing it work; write what failed in the record.

## 1. Open

- [ ] The page opens in Chrome and Edge (and Firefox and Safari when checking them); About shows the deployed commit,
      the same as `/version.json`.
- [ ] A page left open across a deployment shows the update notice (within 10 minutes, or when the tab is shown
      again).

## 2. Screens

- [ ] Create a public screen; the lobby lists it with its theatre.
- [ ] Join it from another device with the invite link, and with the code typed in.
- [ ] A private screen asks for the password; a wrong one is refused with a reason; rejoining later doesn't ask again.
- [ ] Change name… on your own row in Viewers: the other device sees the new name at once.
- [ ] A viewer whose role doesn't allow inviting has no Invite… button; the host's New code reaches only those who may
      invite.
- [ ] "Show what's playing in the lobby" on a public screen: the lobby card says "Now playing: …".
- [ ] Leave: back to the lobby; the other device sees you go.

## 3. Playback and sync

- [ ] Add a file (button, and dropped on the page); it plays on both. "Change copy…" picks another file for an item.
- [ ] Play, pause, seek on the bar and with the arrow keys: the other device follows within a second.
- [ ] Media keys and the browser's media controls show the item and pause/play the screen.
- [ ] **5-minute sync check:** both devices playing, side by side; no jumps, no audible echo, the readout stays "In
      sync". Switch to another tab for a minute and back: still in step.
- [ ] Fullscreen: the controls fade after 3 s and the pointer hides; Esc leaves.
- [ ] Picture and sound: "Show sync details" off hides the drift numbers; it stays off after a reload.
- [ ] An MKV (H.264 and AAC) plays in Firefox and Safari too (rewrapped as it plays); seeking works.
- [ ] A file watched before offers "Resume from m:ss" when the screen starts it; nothing moves until it's clicked.
- [ ] On a phone or tablet: a tap on the video plays or pauses for everyone, a double tap goes fullscreen without
      playing or pausing, and the page doesn't zoom.

## 4. Chat and reactions

- [ ] Messages and a GIF both ways; on another tab or in fullscreen they pop up at the bottom left of the video;
      clicking one opens the chat.
- [ ] A reaction floats up from the bottom on both devices.
- [ ] Mute someone's pop-ups, then hide them, from the viewers list; show them again.

## 5. Subtitles and YouTube

- [ ] A same-named `.srt` picked with the video is offered; sharing it reaches the other device; style and offset
      apply. An MKV's own text track shows as "In the file: …".
- [ ] A YouTube link plays on both, in step; pause and seek follow.

## 6. Leave

- [ ] Close the tab while in a screen: the other device sees you leave.

## Record

| Date | Commit | Browser | Tester | Other device | Result | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |
