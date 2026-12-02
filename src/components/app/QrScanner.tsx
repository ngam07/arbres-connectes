"use client";

import { useEffect, useRef, useState } from "react";
import { translator, type Lang } from "@/lib/i18n/core";
import { app, type AppKey } from "@/lib/i18n/dict/app";
import { qrTarget } from "./qr-target";

/** Scanner intégré : caméra arrière, lecture du QR code de l'arbre, puis ouverture de /t/<jeton>. */
export function QrScanner({ lang, appUrl }: { lang: Lang; appUrl: string }) {
  const t = translator(app, lang);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<AppKey | null>(null);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    let stopped = false;
    let controls: { stop(): void } | null = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("cameraUnavailable");
        return;
      }
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 250 });
        const c = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          video.current!,
          (result) => {
            if (!result || stopped) return;
            const target = qrTarget(result.getText(), appUrl, window.location.origin);
            if (!target) {
              setBad(true);
              return;
            }
            stopped = true;
            controls?.stop();
            // Navigation complète : la page d'arrosage est rendue (et mise en cache) par le serveur.
            window.location.assign(target);
          },
        );
        if (stopped) c.stop();
        else controls = c;
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(name === "NotAllowedError" || name === "SecurityError" ? "cameraDenied" : "cameraUnavailable");
      }
    })();
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, [appUrl]);

  return (
    <div className="space-y-4">
      {error ? (
        <p role="alert" data-testid="camera-error" className="rounded-2xl bg-amber-50 p-5 text-lg font-semibold text-amber-900 ring-1 ring-amber-200">
          {t(error)}
        </p>
      ) : (
        <>
          <div className="relative overflow-hidden rounded-3xl bg-black">
            <video ref={video} className="aspect-square w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-10 rounded-2xl border-4 border-white/80" aria-hidden="true" />
          </div>
          <p className="text-center text-lg">{t("scanHelp")}</p>
        </>
      )}
      {bad && <p role="alert" className="rounded-xl bg-red-50 p-3 text-center text-lg font-medium text-red-700">{t("badQr")}</p>}
    </div>
  );
}
