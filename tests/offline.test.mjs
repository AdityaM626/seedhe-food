import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { requestPushPermission } from "../lib/push-permission.ts";

test("denied push does not prompt again", async () => {
  assert.equal(await requestPushPermission({
    permission: "denied",
    requestPermission: () => assert.fail("A denied browser must not be prompted again."),
  }), "denied");
  assert.equal(await requestPushPermission({
    permission: "default",
    requestPermission: async () => "denied",
  }), "denied");
});

test("offline checkout is neither intercepted nor replayed", async () => {
  const handlers = new Map();
  const precached = [];
  const networkRequests = [];
  let online = false;
  const cache = {
    addAll: async (urls) => { precached.push(...urls); },
    match: async (path) => path === "/offline.html" ? new Response("Public offline shell") : undefined,
  };
  const context = {
    URL, Response, caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    self: {
      location: { origin: "http://localhost" },
      clients: { claim: async () => undefined },
      addEventListener: (event, handler) => handlers.set(event, handler),
    },
    fetch: async (request) => {
      networkRequests.push(request.url);
      if (!online) throw new Error("Offline");
      return new Response("Network response");
    },
  };
  runInNewContext(await readFile(new URL("../public/sw.js", import.meta.url), "utf8"), context);

  let installed;
  handlers.get("install")({ waitUntil: (promise) => { installed = promise; } });
  await installed;
  assert.deepEqual(precached, ["/offline.html", "/icon-192.png", "/icon-512.png"]);

  function dispatch(method, path, mode) {
    let response;
    handlers.get("fetch")({
      request: { url: `http://localhost${path}`, method, mode },
      respondWith: (promise) => { response = promise; },
    });
    return response;
  }

  assert.equal(dispatch("POST", "/cart", "navigate"), undefined);
  assert.equal(await (await dispatch("GET", "/orders/private-order", "navigate")).text(), "Public offline shell");
  assert.equal(dispatch("GET", "/orders/private-order/live", "cors"), undefined);
  online = true;
  assert.equal(await (await dispatch("GET", "/", "navigate")).text(), "Network response");
  assert.deepEqual(networkRequests, ["http://localhost/orders/private-order", "http://localhost/"]);
  assert.equal(handlers.has("sync"), false);
});
