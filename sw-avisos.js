// Sublimarte PDV — avisos no celular (só notificações; não guarda cópia do PDV)
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "Sublimarte PDV", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Sublimarte PDV", {
    body: d.body || "",
    icon: "icone-192.png",
    badge: "icone-192.png",
    tag: d.tag || undefined,
    renotify: true,
    vibrate: [180, 80, 180],
    data: { url: d.url || "./" }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var alvo = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (abas) {
    for (var i = 0; i < abas.length; i++) {
      if (abas[i].url.indexOf(self.registration.scope) === 0 && "focus" in abas[i]) return abas[i].focus();
    }
    return self.clients.openWindow(alvo);
  }));
});
