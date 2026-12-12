const shell = "seedhefood-public-shell-v1";
const publicAssets = ["/offline.html", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(shell).then((cache) => cache.addAll(publicAssets)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const versions = await caches.keys();
    await Promise.all(versions.filter((name) => name.startsWith("seedhefood-public-shell-") && name !== shell)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(async () => {
      const cache = await caches.open(shell);
      return await cache.match("/offline.html") ?? Response.error();
    }));
  } else if (publicAssets.includes(url.pathname) && !url.search) {
    event.respondWith(caches.open(shell).then(async (cache) => await cache.match(request) ?? fetch(request)));
  }
});

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json()?.data;
  } catch {
    return;
  }
  if (data?.source !== "seedhefood" || !/^[A-Fa-f0-9-]{36}$/.test(data.alertId)) return;
  event.waitUntil(self.registration.showNotification("SeedheFood", {
    body: "You have an order update.",
    icon: "/icon-192.png",
    tag: "seedhefood-" + data.alertId,
    renotify: false,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = open.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) {
      await client.navigate("/notifications");
      await client.focus();
    } else await self.clients.openWindow("/notifications");
  })());
});
