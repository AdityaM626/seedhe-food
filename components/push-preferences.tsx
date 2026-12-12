"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestPushPermission } from "@/lib/push-permission";
import { registerPushToken } from "@/app/notifications/actions";

type Config = { apiKey: string; projectId: string; appId: string; messagingSenderId: string; vapidKey: string };
type FirebaseWindow = Window & {
  firebase?: {
    apps: unknown[];
    initializeApp: (config: Omit<Config, "vapidKey">) => void;
    messaging?: () => { getToken: (options: { vapidKey: string; serviceWorkerRegistration: ServiceWorkerRegistration }) => Promise<string> };
  };
};

export function PushPreferences({ config }: { config: Config }) {
  const [appReady, setAppReady] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const router = useRouter();

  async function enable() {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatus("This browser does not support push notifications here.");
      return;
    }
    setPending(true);
    try {
      const permission = await requestPushPermission(Notification);
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "Notification permission is blocked in this browser." : "Notification permission was not granted.");
        return;
      }

      const firebase = (window as FirebaseWindow).firebase;
      if (!firebase?.messaging) throw new Error("Push SDK unavailable.");
      const { vapidKey, ...options } = config;
      if (!firebase.apps.length) firebase.initializeApp(options);
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const activeRegistration = registration.active ? registration : await navigator.serviceWorker.ready;
      const token = await firebase.messaging().getToken({ vapidKey, serviceWorkerRegistration: activeRegistration });
      if (!token || !await registerPushToken(token)) throw new Error("Push registration failed.");
      setStatus("Push alerts enabled on this device.");
      router.refresh();
    } catch {
      setStatus("Push could not be enabled. Check browser support and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <Script src="https://www.gstatic.com/firebasejs/13.0.0/firebase-app-compat.js" onReady={() => setAppReady(true)} onError={() => setStatus("Push setup could not load.")} />
      {appReady && <Script src="https://www.gstatic.com/firebasejs/13.0.0/firebase-messaging-compat.js" onReady={() => setSdkReady(true)} onError={() => setStatus("Push setup could not load.")} />}
      <button type="button" onClick={enable} disabled={!sdkReady || pending} className="cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">
        Enable push on this device
      </button>
      {status && <p role="status">{status}</p>}
    </div>
  );
}
