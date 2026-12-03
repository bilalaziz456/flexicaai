"use client";

import { useEffect, useRef, useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { Notice } from "@/core/ui/notice";

/**
 * Connectivity indicator shown to every panel user. Combines the browser's
 * online/offline events with an active `/api/ping` probe (every 20s) so it catches
 * "wifi up but no real internet / server unreachable", not just a dropped NIC.
 * Renders a notice only when offline (red) or briefly on recovery (green); silent
 * while healthy. PanelShell places it (bottom pill stack on a computer, the bar under
 * the top bar on a phone or tablet) — this returns just the notice. Mount it ONCE: it
 * polls the server.
 * Same-origin fetch → allowed by the CSP.
 */
export function ConnectionStatus() {
  const [online, setOnline] = useState(true);
  const [flashOk, setFlashOk] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;

    const apply = (next: boolean) => {
      if (!mounted) return;
      setOnline((prev) => {
        if (prev === next) return prev;
        if (next) {
          // Recovered: flash "Back online" briefly, then go silent.
          setFlashOk(true);
          if (flashTimer.current) clearTimeout(flashTimer.current);
          flashTimer.current = setTimeout(() => mounted && setFlashOk(false), 3000);
        }
        return next;
      });
    };

    const onOnline = () => apply(true);
    const onOffline = () => apply(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const probe = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        apply(false);
        return;
      }
      try {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 5000);
        const res = await fetch("/api/ping", { cache: "no-store", signal: ctrl.signal });
        clearTimeout(to);
        apply(res.ok);
      } catch {
        apply(false);
      }
    };

    apply(typeof navigator === "undefined" ? true : navigator.onLine);
    const id = setInterval(probe, 20000);
    probe();

    return () => {
      mounted = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      clearInterval(id);
      if (flashTimer.current) clearTimeout(flashTimer.current);
    };
  }, []);

  if (online && !flashOk) return null;

  // Same component as the payment and trial notices: a pill on a computer, a bar on a
  // phone or tablet. Never dismissible — being offline is exactly what must stay said.
  return online ? (
    <Notice tone="success" icon={<Wifi />}>
      Back online
    </Notice>
  ) : (
    <Notice tone="danger" icon={<WifiOff />}>
      No internet connection: changes may not save
    </Notice>
  );
}
