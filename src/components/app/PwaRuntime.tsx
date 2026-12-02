"use client";

import { useCallback, useEffect, useState } from "react";
import { translator, type Lang } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { flushQueue, listQueued, QUEUE_EVENT, setCurrentStudent } from "./offline-queue";

/**
 * Enregistre le service worker et gère la file hors-ligne :
 * envoi automatique au retour du réseau + indicateur « 1 arrosage en attente d'envoi ».
 */
export function PwaRuntime({ lang, studentId }: { lang: Lang; studentId: number }) {
  const t = translator(app, lang);
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<{ sent: number; rejected: number } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setPending((await listQueued(studentId)).length);
    } catch {
      setPending(0);
    }
  }, [studentId]);

  const flush = useCallback(async () => {
    if (!navigator.onLine) return refresh();
    try {
      const r = await flushQueue(studentId);
      if (r.sent || r.rejected) setNotice(r);
    } finally {
      await refresh();
    }
  }, [studentId, refresh]);

  useEffect(() => {
    // Service worker : portée « / » pour couvrir /app et /t/… (cibles des QR codes).
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => reg.active?.postMessage({ type: "warm" }))
        .catch(() => {});
      navigator.serviceWorker.addEventListener("message", (e) => {
        if (e.data?.type === "queue-changed") void refresh();
      });
    }
    void setCurrentStudent(studentId).catch(() => {});

    const goOnline = () => {
      setOnline(true);
      void flush();
    };
    const goOffline = () => setOnline(false);
    const changed = () => void refresh();
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    window.addEventListener(QUEUE_EVENT, changed);
    // État initial + envoi de ce qui attend (application rouverte avec du réseau).
    const first = setTimeout(() => {
      setOnline(navigator.onLine);
      void flush();
    }, 0);
    const timer = setInterval(() => void flush(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(QUEUE_EVENT, changed);
    };
  }, [studentId, flush, refresh]);

  if (online && !pending && !notice) return null;
  return (
    <div className="space-y-2 px-4 pt-3" aria-live="polite">
      {!online && (
        <p className="rounded-xl bg-gray-800 px-4 py-2 text-center text-base font-medium text-white">{t("offline")}</p>
      )}
      {pending > 0 && (
        <div data-testid="pending" className="flex items-center justify-between gap-3 rounded-xl bg-health-orange/15 px-4 py-3 text-base font-semibold text-amber-900">
          <span>{pending === 1 ? t("pendingOne") : t("pendingMany", { n: pending })}</span>
          {online && (
            <button type="button" onClick={() => void flush()} className="rounded-lg bg-amber-600 px-3 py-1 text-white">
              {t("sendNow")}
            </button>
          )}
        </div>
      )}
      {notice && (
        <button type="button" onClick={() => setNotice(null)} className="block w-full space-y-1 rounded-xl bg-emerald-50 px-4 py-2 text-start text-base">
          {notice.sent > 0 && <span className="block font-semibold text-emerald-800">{t("sentNow", { n: notice.sent })}</span>}
          {notice.rejected > 0 && <span className="block font-semibold text-red-700">{t("rejectedNow", { n: notice.rejected })}</span>}
        </button>
      )}
    </div>
  );
}
