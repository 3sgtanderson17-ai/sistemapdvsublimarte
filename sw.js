// Sublimarte PDV — sw.js "de limpeza".
// Versões antigas do PDV usavam uma cópia offline que travava as atualizações.
// Este arquivo apaga essa cópia, se desliga sozinho e recarrega o PDV já na versão nova.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil((async function () {
    var nomes = await caches.keys();
    await Promise.all(nomes.map(function (n) { return caches.delete(n); }));
    await self.registration.unregister();
    var abas = await self.clients.matchAll({ type: "window" });
    abas.forEach(function (c) { try { c.navigate(c.url); } catch (x) {} });
  })());
});
