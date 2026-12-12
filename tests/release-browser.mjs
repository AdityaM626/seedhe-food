import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function eventually(check, failure, waitMs = 7000) {
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw new Error(failure);
}

async function connectChrome(profile) {
  const port = await eventually(async () => {
    try {
      const first = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
      return /^\d{1,5}$/.test(first) ? first : null;
    } catch {
      return null;
    }
  }, "Chrome did not expose its local testing endpoint.");

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((tab) => tab.type === "page");
  assert.ok(target);
  const endpoint = new URL(target.webSocketDebuggerUrl);
  assert.ok(endpoint.protocol === "ws:" && endpoint.hostname === "127.0.0.1");
  const socket = new WebSocket(endpoint);
  await Promise.race([
    new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("Chrome testing connection failed.")), { once: true });
    }),
    delay(5000, undefined, { ref: false }).then(() => { throw new Error("Chrome testing connection timed out."); }),
  ]);

  let id = 0;
  const waiting = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const pending = waiting.get(message.id);
    if (!pending) return;
    waiting.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error("Chrome command failed: " + pending.method));
    else pending.resolve(message.result);
  });
  socket.addEventListener("close", () => {
    for (const { reject, timer } of waiting.values()) {
      clearTimeout(timer);
      reject(new Error("Chrome testing connection closed."));
    }
    waiting.clear();
  });

  return {
    send(method, params = {}) {
      const messageId = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(messageId);
          reject(new Error("Chrome command timed out: " + method));
        }, 10000);
        waiting.set(messageId, { resolve, reject, timer, method });
        socket.send(JSON.stringify({ id: messageId, method, params }));
      });
    },
    close() { socket.close(); },
  };
}

export async function releaseBrowser({ origin, temp, mailbox, disconnect, reconnect, expirePayment, expireSession, runWorker }) {
  const executable = process.env.QA_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const profile = join(temp, "chrome");
  const chrome = spawn(executable, [
    "--headless", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-sync", "--disable-component-update", "--disable-extensions",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
  ], { stdio: "ignore" });
  let startupError;
  chrome.on("error", (error) => { startupError = error; });
  let cdp;
  try {
    try {
      cdp = await connectChrome(profile);
    } catch (error) {
      if (startupError) throw new Error("Unable to start isolated Chrome. Set QA_CHROME to a Chromium executable.");
      throw error;
    }

    const { send } = cdp;
    const version = await send("Browser.getVersion");
    console.log("Browser " + version.product);
    await send("Page.enable");
    await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

    async function browser(fn, ...args) {
      const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error("Browser assertion could not execute.");
      return result.result?.value;
    }

    async function text(expected) {
      await eventually(() => browser((term) => document.body?.innerText.includes(term), expected), "Missing browser text: " + expected);
    }

    async function goto(path) {
      const previous = await browser(() => performance.timeOrigin);
      await send("Page.navigate", { url: origin + path });
      await eventually(() => browser((target, time) => location.pathname === target.split("?")[0]
        && document.readyState === "complete" && performance.timeOrigin !== time, path, previous), "Browser could not load " + path);
    }

    async function currentOrder() {
      return eventually(() => browser(() => /^\/orders\/[A-F0-9]{16}$/.test(location.pathname) && location.pathname), "No order detail appeared.");
    }

    async function click(label, within = "") {
      await eventually(() => browser((expected, container) => {
        const root = container ? document.querySelector(container) : document;
        const element = [...(root?.querySelectorAll("button,a") ?? [])].find((item) =>
          (item.textContent.trim() === expected || item.getAttribute("aria-label") === expected) && item.getClientRects().length && !item.disabled);
        if (!element) return false;
        element.click();
        return true;
      }, label, within), "Browser control was unavailable: " + label);
    }

    async function fill(fields) {
      await browser((values) => {
        for (const [name, value] of Object.entries(values)) {
          const input = [...document.querySelectorAll("input,textarea")].find((item) => item.name === name && item.getClientRects().length);
          if (!input) throw new Error("Field missing");
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }, fields);
    }

    async function key(value, code) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: value, code, windowsVirtualKeyCode: value === "Tab" ? 9 : 13 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: value, code, windowsVirtualKeyCode: value === "Tab" ? 9 : 13 });
    }

    async function signedIn() {
      const result = await send("Network.getCookies", { urls: [origin] });
      const cookie = result.cookies.find(({ name }) => name === "seedhefood_session");
      assert.ok(cookie);
      return cookie.value;
    }

    async function switchAccount(value) {
      await send("Network.clearBrowserCookies");
      if (value) await send("Network.setCookie", { name: "seedhefood_session", value, url: origin, path: "/", httpOnly: true, sameSite: "Lax" });
    }

    async function readMail(email, subject) {
      return eventually(async () => {
        for (const name of await readdir(mailbox)) {
          if (!name.endsWith(".json")) continue;
          const message = JSON.parse(await readFile(join(mailbox, name), "utf8"));
          if (message.to === email && message.subject === subject) return message.body;
        }
        return null;
      }, "A QA mailbox message was not generated.");
    }

    async function logIn(email, password) {
      await goto("/account/sign-in");
      await fill({ email, password });
      await click("Sign in");
    }

    async function prepareOrder(canteen, item) {
      await goto("/canteens/" + canteen);
      await click("Add " + item + " to cart");
      await text("Your cart");
      await click("Review order");
      await text("Place cash order");
    }

    await goto("/");
    await text("Order food on campus");
    await key("Tab", "Tab");
    assert.equal(await browser(() => document.activeElement.textContent.trim()), "Skip to main content");
    assert.equal(await browser(() => getComputedStyle(document.activeElement).outlineStyle), "solid");
    await key("Enter", "Enter");
    await eventually(() => browser(() => document.activeElement.id === "main-content"), "Skip link did not move focus.");
    await goto("/canteens/north-canteen");
    await text("Veg Thali");
    assert.ok(await browser(() => innerWidth === 390 && document.documentElement.scrollWidth <= innerWidth));
    await goto("/canteens/south-canteen");
    await text("Masala Dosa");
    assert.ok(await browser(() => document.documentElement.scrollWidth <= innerWidth));

    const customerEmail = "release-customer@seedhefood.test";
    const password = randomBytes(16).toString("hex");
    await goto("/account/register");
    await fill({ name: "Local Release Customer", email: customerEmail, universityId: "RELEASE-TEST" });
    await click("Send verification code");
    await text("Verify your account");
    const verification = await readMail(customerEmail, "Verify your SeedheFood account");
    await fill({ token: verification, password });
    await click("Verify and set password");
    await text("Email verified");
    await logIn(customerEmail, password);
    await text("Your account");
    const customer = await signedIn();

    await prepareOrder("north-canteen", "Veg Thali");
    await eventually(() => browser(() => Boolean(navigator.serviceWorker?.controller)), "The offline service worker did not take control.");
    await disconnect();
    try {
      await click("Place cash order");
      await delay(500);
      await goto("/orders");
      await text("SeedheFood is offline");
    } finally {
      await reconnect();
    }
    await goto("/orders");
    await text("You haven’t placed any orders yet.");
    await goto("/cart");
    await click("Place cash order");
    const order = await currentOrder();
    await text("Awaiting canteen approval");

    await switchAccount();
    const northEmail = "north-admin@seedhefood.test";
    await logIn(northEmail, await readMail(northEmail, "Local SeedheFood account credentials"));
    await text("North Canteen staff dashboard");
    const north = await signedIn();
    await goto("/staff/south-canteen/orders");
    await text("Page not found");
    await goto("/staff/north-canteen/orders");
    await click("Accept order");
    await text("Start preparing");
    await click("Start preparing");
    await text("Mark ready");
    await click("Mark ready");
    await text("Confirm cash received");

    await switchAccount(customer);
    await goto(order);
    await text("Ready for pickup");
    const code = await browser(() => document.querySelector("[data-pickup-code]")?.textContent);
    assert.match(code, /^\d{6}$/);
    await switchAccount(north);
    await goto("/staff/north-canteen/orders");
    await click("Confirm cash received");
    await text("Verify and collect");
    await fill({ code });
    await click("Verify and collect");
    await text("Collected ·");

    await switchAccount(customer);
    await goto(order);
    await text("Collected");
    await click("View receipt");
    await text("SeedheFood receipt");
    await text("₹95.00");

    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await prepareOrder("south-canteen", "Masala Dosa");
    await click("Choose online test payment");
    const online = await currentOrder();
    await click("Prepare test checkout");
    await click("Simulate payment failure");
    await text("The last payment attempt failed.");
    await click("Simulate payment success");
    await text("Awaiting canteen approval");
    await fill({ reason: "Synthetic browser refund check" });
    await click("Cancel order");
    await text("Refund queued");
    await runWorker();
    await goto(online);
    await text("Refund processed");

    await prepareOrder("south-canteen", "Masala Dosa");
    await click("Choose online test payment");
    const expired = await currentOrder();
    await click("Prepare test checkout");
    await text("Simulate payment success");
    expirePayment(expired.split("/").at(-1));
    await runWorker();
    await goto(expired);
    await text("Payment window expired");
    await click("Simulate a late payment");
    await text("Refund queued");
    await runWorker();
    await goto(expired);
    await text("Refund processed");
    await text("Payment window expired");

    expireSession();
    await send("Page.navigate", { url: origin + "/account" });
    await eventually(() => browser(() => location.pathname === "/account/sign-in"), "Expired session was not redirected.");
    const adminEmail = "super-admin@seedhefood.test";
    await logIn(adminEmail, await readMail(adminEmail, "Local SeedheFood account credentials"));
    await text("Platform administration");
    await goto("/admin/refunds");
    await text("Refund processed");
    await goto("/reports");
    await text("Canteen reports");
    await text("Export CSV");
    await goto("/canteens/qa-does-not-exist");
    await text("Canteen not found");
    console.log("Chrome passed mobile and desktop smoke, keyboard focus, offline checkout isolation, registration, cash pickup, test payment/refund/expiry, role isolation and admin views.");
  } finally {
    cdp?.close();
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const exited = once(chrome, "exit");
      chrome.kill();
      await exited;
    }
  }
}
