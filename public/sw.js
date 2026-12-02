/*
 * Service worker de l'application des parrains (Arbres Connectés).
 * Écrit à la main, volontairement simple. Changer VERSION à chaque modification.
 *
 * - Pages /app et /t/… : réseau d'abord, repli sur la dernière version en cache.
 * - Fichiers statiques Next (/_next/static, immuables) et icônes : cache d'abord.
 * - JAMAIS de cache pour /api ni /admin.
 * - Hors-ligne et QR jamais ouvert : page /app/hors-ligne (autonome) pour noter l'arrosage.
 * - File d'attente des arrosages : IndexedDB « ac-offline » (même format que
 *   src/components/app/offline-queue.ts), envoyée par Background Sync.
 * - Notifications push : charge JSON { title, body, url }.
 */
const VERSION = "v1";
const PAGES = "ac-pages-" + VERSION;
const ASSETS = "ac-assets-" + VERSION;
const OFFLINE_URL = "/app/hors-ligne";
const SYNC_TAG = "ac-waterings";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(warm());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== PAGES && key !== ASSETS) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** Met en cache la page hors-ligne et l'accueil (avec la session du collégien). */
async function warm() {
  const cache = await caches.open(PAGES);
  for (const url of [OFFLINE_URL, "/app"]) {
    try {
      const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
      if (res.ok && !res.redirected) await cache.put(url, res);
    } catch {
      // pas de réseau : on réessaiera au prochain « warm »
    }
  }
}

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "warm") event.waitUntil(warm());
  // Déconnexion : on efface les pages personnelles gardées en cache.
  if (type === "clear") event.waitUntil(caches.delete(PAGES));
  if (type === "flush") event.waitUntil(flushQueue());
});

function isPwaPage(path) {
  if (path === "/app/login" || path.startsWith("/app/login/")) return false;
  return path === "/app" || path.startsWith("/app/") || path.startsWith("/t/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith("/api/") || path === "/api" || path.startsWith("/admin")) return; // jamais en cache

  if (path.startsWith("/_next/static/") || path.startsWith("/icons/")) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (req.mode === "navigate" && isPwaPage(path)) {
    event.respondWith(networkFirst(req, path));
  }
});

async function cacheFirst(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req, path) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    // Redirections (connexion…) et erreurs : jamais gardées.
    if (res.ok && !res.redirected && res.type === "basic") cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    // QR code jamais ouvert : page autonome qui lit le jeton dans l'adresse.
    if (path.startsWith("/t/") || path === OFFLINE_URL) {
      const off = await cache.match(OFFLINE_URL, { ignoreVary: true });
      if (off) return off;
    }
    const home = await cache.match("/app", { ignoreVary: true });
    return home || Response.error();
  }
}

// ─── File d'attente des arrosages (Background Sync) ───────────────────────────

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("ac-offline", 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("waterings")) db.createObjectStore("waterings", { keyPath: "clientUuid" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function idb(store, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

const FINAL_REJECT = [400, 403, 404, 409, 413];

async function flushQueue() {
  const studentId = await idb("meta", "readonly", (s) => s.get("studentId"));
  if (!studentId) return;
  const items = (await idb("waterings", "readonly", (s) => s.getAll()))
    .filter((i) => i.studentId === studentId)
    .sort((a, b) => a.createdAt - b.createdAt);
  let changed = false;
  for (const item of items) {
    const fd = new FormData();
    fd.set("token", item.token);
    fd.set("clientUuid", item.clientUuid);
    fd.set("clientTime", item.clientTime);
    if (item.liters) fd.set("liters", item.liters);
    if (item.photo) fd.set("photo", new File([item.photo], "photo.jpg", { type: item.photo.type || "image/jpeg" }));
    let res;
    try {
      res = await fetch("/api/app/waterings", { method: "POST", body: fd, credentials: "same-origin" });
    } catch {
      throw new Error("offline"); // Background Sync réessaiera plus tard
    }
    if (res.ok || FINAL_REJECT.includes(res.status)) {
      await idb("waterings", "readwrite", (s) => s.delete(item.clientUuid));
      changed = true;
    } else {
      break;
    }
  }
  if (changed) {
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "queue-changed" });
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG) event.waitUntil(flushQueue());
});

// ─── Notifications push ───────────────────────────────────────────────────────

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Arbres Connectés";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  // Uniquement des liens internes (pas de redirection vers un autre site).
  const url = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/app";
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).pathname === url && "focus" in w) return w.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});
