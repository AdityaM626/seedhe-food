export function requestErrorLog(
  error: unknown,
  request: { method: string },
  context: { routePath: string; routeType: string },
) {
  const types = ["render", "route", "action", "proxy"];
  const names = ["Error", "TypeError", "RangeError", "PostgresError", "TimeoutError", "AbortError"];
  const method = /^(GET|POST|HEAD|PUT|PATCH|DELETE|OPTIONS)$/.test(request.method) ? request.method : "OTHER";
  const route = /^\/[a-zA-Z0-9/_()[\].-]{0,160}$/.test(context.routePath) ? context.routePath : "/unknown";
  const details = error && typeof error === "object" ? error : {};
  const name = "name" in details && typeof details.name === "string" ? details.name : "";
  const digest = "digest" in details && typeof details.digest === "string" && /^\d{1,20}$/.test(details.digest)
    ? details.digest
    : undefined;
  return {
    event: "request_error",
    method,
    route,
    operation: types.includes(context.routeType) ? context.routeType : "unknown",
    error: names.includes(name) ? name : "UnknownError",
    ...(digest ? { digest } : {}),
  };
}
