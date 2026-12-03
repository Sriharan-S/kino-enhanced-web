import { describe, expect, it } from "vitest";
import { PRODUCTION_DEFAULTS, syncDetailsShown } from "../src/core/release";

describe("production defaults (C-20.8)", () => {
  it("follow the release until the viewer chooses", () => {
    expect(syncDetailsShown(null)).toBe(!PRODUCTION_DEFAULTS);
    expect(syncDetailsShown(null, true)).toBe(false);
    expect(syncDetailsShown(null, false)).toBe(true);
  });

  it("keep the viewer's choice either way", () => {
    expect(syncDetailsShown("1", true)).toBe(true);
    expect(syncDetailsShown("0", false)).toBe(false);
    expect(syncDetailsShown("junk", true)).toBe(false);
  });
});
