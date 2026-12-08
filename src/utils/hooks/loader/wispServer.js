const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * Resolve the browser's Wisp WebSocket endpoint.
 *
 * Production Vercel deployments rewrite /wisp/ to the native /api/wisp
 * WebSocket Function. Node deployments continue to handle /wisp/ directly.
 */
export function resolveWispServer(configuredServer) {
  const localDefault =
    (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/wisp/";
  const savedServer = String(configuredServer || "").trim();

  if (!savedServer) return localDefault;

  try {
    const candidate = new URL(savedServer, location.href);
    if (candidate.protocol !== "ws:" && candidate.protocol !== "wss:") {
      return localDefault;
    }

    if (candidate.hostname === "studylive.up.railway.app" &&
        candidate.pathname.replace(/\/+$/, "") === "/wisp") {
      return localDefault;
    }

    if (candidate.host === location.host &&
        candidate.pathname.replace(/\/+$/, "") === "/wisp") {
      return localDefault;
    }

    return candidate.href;
  } catch {
    return localDefault;
  }
}
