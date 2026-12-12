"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<unknown> };

export function InstallApp({ showButton = false }: { showButton?: boolean }) {
  const [prompt, setPrompt] = useState<InstallEvent>();
  useEffect(() => {
    if (!showButton && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    if (!showButton) return;

    function available(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallEvent);
    }
    function installed() {
      setPrompt(undefined);
    }
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", installed);
    };
  }, [showButton]);

  if (!prompt) return null;
  return (
    <button type="button" className="cursor-pointer font-semibold text-primary" onClick={() => {
      setPrompt(undefined);
      void prompt.prompt().catch(() => undefined);
    }}>
      Install app
    </button>
  );
}
