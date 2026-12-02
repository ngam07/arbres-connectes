"use client";

import { useEffect, useState } from "react";
import { translator, type Lang } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";

function keyToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State = "loading" | "unsupported" | "denied" | "off" | "on";

/** Bouton « Activer les notifications » (abonnement Web Push enregistré côté serveur). */
export function PushButton({ lang, vapidPublicKey }: { lang: Lang; vapidPublicKey: string }) {
  const t = translator(app, lang);
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      let s: State = "off";
      if (!vapidPublicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        s = "unsupported";
      } else if (Notification.permission === "denied") {
        s = "denied";
      } else {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = await reg?.pushManager.getSubscription();
        s = sub && Notification.permission === "granted" ? "on" : "off";
      }
      if (alive) setState(s);
    })().catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, [vapidPublicKey]);

  async function enable() {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(vapidPublicKey) }));
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      setState(res.ok ? "on" : "off");
    } catch {
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return null;
  if (state === "unsupported" || state === "denied") {
    return <p className="text-center text-sm text-gray-500">{t(state === "denied" ? "notifDenied" : "notifUnsupported")}</p>;
  }
  if (state === "on") {
    return (
      <div className="flex items-center justify-center gap-3 text-base">
        <span className="font-medium text-emerald-800">{t("notifOn")}</span>
        <button type="button" disabled={busy} onClick={disable} className="text-sm text-gray-500 underline">
          {t("notifOff")}
        </button>
      </div>
    );
  }
  return (
    <button type="button" disabled={busy} onClick={enable}
      className="w-full rounded-2xl border-2 border-emerald-600 bg-white py-3 text-lg font-semibold text-emerald-700 active:bg-emerald-50 disabled:opacity-60">
      {t("notifEnable")}
    </button>
  );
}
