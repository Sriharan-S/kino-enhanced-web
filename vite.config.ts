import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// The version and deployed commit (C-20.7), built in, and written to /version.json so an open page can tell that a
// newer build is out (C-20.4).
const version = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version;
const commit = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
  } catch {
    return "dev";
  }
})();
const built = new Date().toISOString();

const versionFile = (): Plugin => ({
  name: "kino-version",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version, commit, built }) + "\n" });
  },
});

export default defineConfig({
  plugins: [react(), versionFile()],
  define: {
    __KINO_VERSION__: JSON.stringify(version),
    __KINO_COMMIT__: JSON.stringify(commit),
    __KINO_BUILT__: JSON.stringify(built),
  },
  build: { target: "es2022", sourcemap: true },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
