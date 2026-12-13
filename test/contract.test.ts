// Contract tests against the protocol's canonical examples (C-2.3), as on Windows: every server example parses, and
// every client message in the spec is one this client sends (or is listed here as not sent, with the reason).
// The examples live in the main repo: a sibling checkout (../kino or ../kino-enhanced), or KINO_PROTOCOL_DIR.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseServerMessage } from "../src/core/protocol";

function protocolDir(): string | null {
  const env = process.env.KINO_PROTOCOL_DIR;
  if (env) return env;
  for (const name of ["kino", "kino-enhanced"]) {
    const p = resolve(__dirname, "..", "..", name, "protocol");
    if (existsSync(join(p, "examples"))) return p;
  }
  return null;
}

const dir = protocolDir();
const examples = (side: "client" | "server") =>
  readdirSync(join(dir!, "examples", side))
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ file: f, json: readFileSync(join(dir!, "examples", side, f), "utf8") }));

/** Client messages the web doesn't send, and why. */
const NOT_SENT: Record<string, string> = {
  buffering: "the older form of status; this client sends status: buffering",
  reanchor: "the theatre ignores it since one timeline (C-11.15); nobody re-anchors",
  "item.tracks": "tracks for everyone (C-12.17, C-12.19) are not built on the web yet",
};

describe.skipIf(!dir)("protocol contract (examples from the main repo)", () => {
  it("parses every server example", () => {
    const files = examples("server");
    expect(files.length).toBeGreaterThan(0);
    for (const { file, json } of files) {
      const m = parseServerMessage(json);
      expect(m, file).not.toBeNull();
      expect(m!.type, file).toBe((JSON.parse(json) as { type: string }).type);
    }
  });

  it("sends every client message in the spec", () => {
    const source = ["src/core/session.ts"].map((f) => readFileSync(resolve(__dirname, "..", f), "utf8")).join("\n");
    const sent = new Set([...source.matchAll(/send\(\s*"([a-z.]+)"/g)].map((m) => m[1]));
    const missing = examples("client")
      .map(({ json }) => (JSON.parse(json) as { type: string }).type)
      .filter((t) => !sent.has(t) && !(t in NOT_SENT));
    expect(missing).toEqual([]);
    for (const t of Object.keys(NOT_SENT)) expect(sent.has(t), `${t} is listed as not sent but is`).toBe(false);
  });
});
