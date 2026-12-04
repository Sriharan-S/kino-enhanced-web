// About (C-20.7): version and deployed commit, licence, source, credits, and what stays here and what is shared.
import { BUILT, COMMIT, VERSION } from "../core/version";
import { Dialog } from "./common";

const REPO = "https://github.com/Sriharan-S/kino-enhanced-web";

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const built = new Date(BUILT);
  return (
    <Dialog title="About Kino" onClose={onClose}>
      <div className="about">
        <p>
          <strong>Kino</strong> for the web, version {VERSION}
          {COMMIT !== "dev" && (
            <>
              {" "}
              (
              <a href={`${REPO}/commit/${COMMIT}`} target="_blank" rel="noreferrer">
                {COMMIT}
              </a>
              {Number.isFinite(built.getTime()) ? `, ${built.toISOString().slice(0, 10)}` : ""})
            </>
          )}
          .
        </p>
        <p className="small">
          Free software under the{" "}
          <a href={`${REPO}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
            GNU GPL, version 3 or later
          </a>
          . Source:{" "}
          <a href={REPO} target="_blank" rel="noreferrer">
            kino-enhanced-web
          </a>
          ; theatres and docs:{" "}
          <a href="https://github.com/Sriharan-S/kino-enhanced" target="_blank" rel="noreferrer">
            kino-enhanced
          </a>
          .{" "}
          <a href={`${REPO}/blob/main/CHANGELOG.md`} target="_blank" rel="noreferrer">
            What's new
          </a>
        </p>

        <h3>Stays on this device</h3>
        <p className="small muted">
          The files you play (Kino never sends video), a random device key (screens get a different token made from it, so they can't link
          you), your name, the screens you've joined, and your settings: sync offset, picture, volume and subtitles.
        </p>

        <h3>Shared with the theatre and your screen</h3>
        <p className="small muted">
          Your name, the kind of device, your sync status and ping, chat and reactions, the names and lengths of files you add to the
          playlist, links you add, and subtitle files you choose to share.
        </p>

        <h3>Credits</h3>
        <ul className="small muted">
          <li>React (MIT licence)</li>
          <li>Material Symbols by Google (Apache licence 2.0) · Lexend by Bonnie Shaver-Troup and others (SIL Open Font Licence)</li>
          <li>YouTube videos play in YouTube's own player, under YouTube's terms</li>
          <li>Theatres run on Cloudflare Workers</li>
        </ul>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}
