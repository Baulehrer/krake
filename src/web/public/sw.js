/* KRAKE Service Worker: hält nur die App-Hülle bereit. /api und YouTube gehen immer ans Netz. */
const HUELLE = "krake-huelle-v1"
const DATEIEN = ["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"]

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(HUELLE).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()))
})
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== HUELLE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return
  // Netz zuerst (immer neueste Version), Cache nur als Rückfall ohne Verbindung
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const kopie = r.clone(); caches.open(HUELLE).then((c) => c.put(e.request, kopie)) }
        return r
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/")))
  )
})
