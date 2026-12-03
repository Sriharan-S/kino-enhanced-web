// Noticing a newer deployment (C-20.4): only a different, real commit counts; failures say nothing.
import { describe, expect, it } from "vitest";
import { newerBuildOut } from "../src/core/version";

const answer = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

describe("update notice", () => {
  it("is shown when the deployed commit differs", async () => {
    expect(await newerBuildOut(answer({ commit: "b2" }), "a1")).toBe(true);
    expect(await newerBuildOut(answer({ commit: "a1" }), "a1")).toBe(false);
  });

  it("stays quiet when it can't tell", async () => {
    expect(await newerBuildOut(answer({ commit: "b2" }), "dev")).toBe(false); // a dev build
    expect(await newerBuildOut(answer({ commit: "dev" }), "a1")).toBe(false);
    expect(await newerBuildOut(answer({}, false), "a1")).toBe(false);
    expect(await newerBuildOut((async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch, "a1")).toBe(false);
  });
});
