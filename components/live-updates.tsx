"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function LiveUpdates({ endpoint, initialVersion, allowSound = false }: {
  endpoint: string;
  initialVersion: string;
  allowSound?: boolean;
}) {
  const router = useRouter();
  const [stale, setStale] = useState(false);
  const [sound, setSound] = useState(false);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | null = null;
    let version = initialVersion;
    let failures = 0;
    let disposed = false;

    async function poll() {
      if (disposed || document.hidden) return;
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort("timeout"), 5000);
      try {
        const response = await fetch(endpoint, { cache: "no-store", redirect: "error", signal: controller.signal });
        if (!response.ok) throw new Error("Live refresh failed");
        const result: { version: string } = await response.json();
        if (disposed || document.hidden || controller.signal.aborted) return;

        setStale(false);
        failures = 0;
        if (result.version !== version) {
          version = result.version;
          if (sound && audio.current?.state === "running") {
            const context = audio.current;
            const tone = context.createOscillator();
            const volume = context.createGain();
            tone.frequency.value = 660;
            volume.gain.value = 0.08;
            tone.connect(volume).connect(context.destination);
            tone.start();
            tone.stop(context.currentTime + 0.18);
          }
          router.refresh();
        }
      } catch {
        if (disposed || document.hidden || controller.signal.reason === "hidden") return;
        setStale(true);
        failures++;
      } finally {
        clearTimeout(timeout);
        if (request === controller) request = null;
        if (!disposed && !document.hidden && !request && controller.signal.reason !== "hidden") {
          timer = setTimeout(poll, Math.min(30000, 6000 * 2 ** failures));
        }
      }
    }

    function visibility() {
      clearTimeout(timer);
      if (document.hidden) request?.abort("hidden");
      else void poll();
    }

    timer = setTimeout(poll, 6000);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [endpoint, initialVersion, router, sound]);

  useEffect(() => () => { if (audio.current) void audio.current.close(); }, []);

  async function toggleSound() {
    if (sound) {
      setSound(false);
      return;
    }
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSound(true);
    } catch {
      setSound(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <p role="status">{stale ? "Updates are delayed. Reconnecting…" : "Live updates on"}</p>
      {allowSound && <button className="cursor-pointer font-semibold text-primary" aria-pressed={sound} onClick={toggleSound}>Sound {sound ? "on" : "off"}</button>}
    </div>
  );
}
