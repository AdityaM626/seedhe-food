export function requestPushPermission(notification: Pick<typeof Notification, "permission" | "requestPermission">) {
  return notification.permission === "denied" ? Promise.resolve("denied" as const) : notification.requestPermission();
}
