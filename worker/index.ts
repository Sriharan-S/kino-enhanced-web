// The kino-web Worker: the built app from static assets (single-page-app fallback), /api/gifs (GIF search with the
// GIPHY_API_KEY secret) and /api/link (a direct link's file name, from its server's headers). Only /api/* runs this
// script (`run_worker_first` in wrangler.jsonc); every other request is a free static-asset request.
import { type Env, GIFS_PATH, handleGifs, type Waiter } from "./gifs";
import { handleLink, LINK_PATH } from "./link";

// Workers have caches.default; the DOM types (which this project uses) only know CacheStorage.
const edgeCache = () => (caches as unknown as { default: Cache }).default;

export default {
  async fetch(request: Request, env: Env, ctx: Waiter): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === GIFS_PATH) return handleGifs(request, env, ctx, edgeCache());
    if (pathname === LINK_PATH) return handleLink(request, ctx, edgeCache());
    if (pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
