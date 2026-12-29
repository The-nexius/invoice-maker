/* Invoice Maker service worker — cache-first app shell; the app works
 * fully offline after the first load. Bump VERSION on every deploy. */
var VERSION = "cs-invoice-maker-v4";
var SHELL = ["./", "index.html", "styles.css", "app.js", "totals.js",
             "vendor/jspdf.umd.min.js", "manifest.webmanifest", "icon.svg"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); })
    .then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { if (k !== VERSION) return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  var fresh = e.request.mode === "navigate" || url.pathname.endsWith(".js") || url.pathname.endsWith(".html");
  if (fresh && url.origin === location.origin) {
    /* Network-first for the page and its scripts: a new deploy reaches
       returning visitors on their next load; cache is the offline fallback. */
    e.respondWith(fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(VERSION).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () { return caches.match(e.request); }));
    return;
  }
  e.respondWith(caches.match(e.request).then(function (hit) {
    return hit || fetch(e.request);
  }));
});
