const STATIC_CACHE = "mpmv-static-v3";
const PAGES_CACHE = "mpmv-pages-v3";

const PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/workers/omr.worker.js",
  "/wasm/omr_core_rs.js",
  "/wasm/omr_core_rs_bg.wasm",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== PAGES_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "CLEAR_USER_CACHE") {
    event.waitUntil(caches.delete(PAGES_CACHE));
    return;
  }

  if (data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(PAGES_CACHE).then(async (cache) => {
        for (const rawUrl of data.urls) {
          try {
            const res = await fetch(rawUrl, { credentials: "same-origin" });
            if (res.ok && !res.redirected) {
              await cache.put(rawUrl, res.clone());
            }
          } catch {
            // Ignora falha individual
          }
        }
      }),
    );
  }
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/wasm/") ||
    pathname.startsWith("/workers/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/_next/static/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/icon.png"
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/api/public/")) {
    return;
  }

  // Assets estaticos e binarios WASM: cache-first
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: false });
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok && !fresh.redirected) {
          cache.put(req, fresh.clone()).catch(() => undefined);
        }
        return fresh;
      }),
    );
    return;
  }

  // Navegacao HTML ou RSC flight: network-first com fallback no cache offline
  const isNav = req.mode === "navigate" || req.headers.get("RSC") === "1";
  if (isNav) {
    event.respondWith(
      caches.open(PAGES_CACHE).then(async (cache) => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok && !fresh.redirected) {
            cache.put(req, fresh.clone()).catch(() => undefined);
            cache.put(url.pathname, fresh.clone()).catch(() => undefined);
          }
          return fresh;
        } catch {
          const exact = await cache.match(req);
          if (exact) return exact;
          const byPath = await cache.match(url.pathname);
          if (byPath) return byPath;
          const fallbackCorrigir = await cache.match("/corrigir");
          if (fallbackCorrigir) return fallbackCorrigir;
          return new Response(
            "<!doctype html><html lang='pt-BR'><body style='font-family:sans-serif;padding:24px'><h2>Sem conexão</h2><p>Abra esta página uma vez conectado para liberar o modo offline.</p></body></html>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          );
        }
      }),
    );
  }
});
