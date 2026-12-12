import assert from "node:assert/strict";
import test from "node:test";
import { requestErrorLog } from "../lib/request-logging.ts";

test("request error logging includes the route template and omits request data", () => {
  const event = requestErrorLog(
    { name: "PostgresError", message: "customer@example.test", digest: "12345" },
    { method: "POST", path: "/orders/customer-secret", headers: { cookie: "secret-cookie" } },
    { routePath: "/orders/[reference]", routeType: "action" },
  );
  assert.deepEqual(event, {
    event: "request_error", method: "POST", route: "/orders/[reference]",
    operation: "action", error: "PostgresError", digest: "12345",
  });
});

test("unexpected log metadata falls back to safe labels", () => {
  const event = requestErrorLog(
    { name: "token", digest: "not-a-safe-digest" },
    { method: "invalid" },
    { routePath: "/search?q=secret", routeType: "other" },
  );
  assert.deepEqual(event, { event: "request_error", method: "OTHER", route: "/unknown", operation: "unknown", error: "UnknownError" });
});
