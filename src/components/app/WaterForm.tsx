"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { waterAction } from "@/app/t/[token]/actions";
import { translator, type Lang } from "@/lib/i18n/core";
import { app, type AppKey } from "@/lib/i18n/dict/app";
import type { WaterResult } from "@/lib/watering-service";
import { bidi, whenText } from "./format";
import { enqueueWatering, shrinkPhoto } from "./offline-queue";

export type Blocked = { nextAllowedAt: string; last: { at: string; by: string | null } | null };

type Props = {
  lang: Lang;
  tz: string;
  nowIso: string;
  token: string;
  studentId: number;
  defaultLiters: number;
  blocked: Blocked | null;
  dead: boolean;
};

const ERR: Partial<Record<string, AppKey>> = {
  unauthorized: "errSession",
  invalid: "errLiters",
  not_found: "errGeneric",
  not_sponsor: "notYourTree",
  photo_too_large: "errPhotoTooLarge",
  photo_bad_type: "errPhotoBadType",
  error: "errGeneric",
};

/**
 * Écran d'arrosage (après scan). Le serveur a calculé canWater() pour CE scan ;
 * il le recalcule encore à l'envoi. Sans réseau, l'arrosage part dans la file du téléphone.
 */
export function WaterForm({ lang, tz, nowIso, token, studentId, defaultLiters, blocked: initialBlocked, dead }: Props) {
  const t = translator(app, lang);
  const [blocked, setBlocked] = useState<Blocked | null>(initialBlocked);
  const [deadNow, setDeadNow] = useState(dead);
  const [done, setDone] = useState<null | "ok" | "duplicate" | "queued">(null);
  const [error, setError] = useState<AppKey | null>(null);
  const [pending, start] = useTransition();
  const [now, setNow] = useState(() => new Date(nowIso));

  // Page gardée en cache hors-ligne : si l'heure autorisée est passée, on débloque le formulaire
  // (le serveur re-vérifiera à l'envoi).
  useEffect(() => {
    if (!blocked) return;
    const ms = new Date(blocked.nextAllowedAt).getTime() - Date.now();
    if (ms > 2_000_000_000) return;
    const id = setTimeout(() => {
      setNow(new Date());
      setBlocked(null);
    }, Math.max(ms, 0));
    return () => clearTimeout(id);
  }, [blocked]);

  async function queue(fd: FormData, photo: Blob | null) {
    await enqueueWatering({
      clientUuid: String(fd.get("clientUuid")),
      token,
      liters: (fd.get("liters") as string) || null,
      clientTime: String(fd.get("clientTime")),
      photo,
      studentId,
      createdAt: Date.now(),
    });
    setDone("queued");
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const liters = (form.elements.namedItem("liters") as HTMLInputElement).value.trim();
    const n = Number(liters.replace(",", "."));
    if (!(n >= 0.5 && n <= 200)) return setError("errLiters");
    const file = (form.elements.namedItem("photo") as HTMLInputElement).files?.[0];
    setError(null);
    start(async () => {
      const photo = file && file.size ? await shrinkPhoto(file) : null;
      const fd = new FormData();
      fd.set("token", token);
      fd.set("liters", String(n));
      fd.set("clientUuid", crypto.randomUUID());
      fd.set("clientTime", new Date().toISOString());
      if (photo) fd.set("photo", new File([photo], "photo.jpg", { type: photo.type || "image/jpeg" }));
      try {
        if (!navigator.onLine) return await queue(fd, photo);
        let r: WaterResult;
        try {
          r = await waterAction(fd);
        } catch {
          // Réseau coupé pendant l'envoi : on garde l'arrosage (le clientUuid évite tout doublon).
          return await queue(fd, photo);
        }
        if (r.ok) return setDone(r.duplicate ? "duplicate" : "ok");
        if (r.error === "too_soon") {
          setNow(new Date());
          return setBlocked({ nextAllowedAt: r.nextAllowedAt, last: r.last });
        }
        if (r.error === "dead") return setDeadNow(true);
        setError(ERR[r.error] ?? "errGeneric");
      } catch {
        setError("errGeneric");
      }
    });
  }

  if (done) {
    const msg = done === "ok" ? "wateredOk" : done === "duplicate" ? "wateredDuplicate" : "queuedOk";
    return (
      <div className="space-y-4 text-center">
        <p role="status" data-testid="water-done" data-state={done}
          className={`rounded-2xl p-6 text-xl font-bold ${done === "queued" ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}>
          {t(msg)}
        </p>
        <Link href="/app" className="block rounded-2xl bg-emerald-600 py-4 text-xl font-semibold text-white">{t("backHome")}</Link>
      </div>
    );
  }

  if (deadNow) {
    return <p role="alert" className="rounded-2xl bg-gray-100 p-5 text-lg font-semibold">{t("deadTree")}</p>;
  }

  if (blocked) {
    return (
      <div role="alert" data-testid="water-blocked" className="space-y-2 rounded-2xl bg-sky-50 p-5 ring-1 ring-sky-200">
        {blocked.last && (
          <p className="text-xl font-bold text-sky-900">
            {t("alreadyWatered", {
              when: whenText(t, blocked.last.at, now, lang, tz),
              name: bidi(blocked.last.by ?? t("byTeam")),
            })}
          </p>
        )}
        <p className="text-lg text-sky-900">{t("nextPossible", { when: whenText(t, blocked.nextAllowedAt, now, lang, tz) })}</p>
      </div>
    );
  }

  const field = "mt-2 block w-full rounded-2xl border-2 border-gray-300 bg-white px-4 py-3 text-xl focus:border-emerald-600 focus:outline-none";
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate data-testid="water-form">
      <label className="block text-lg font-semibold">
        {t("quantity")}
        <input name="liters" type="number" inputMode="decimal" min={0.5} max={200} step={0.5}
          defaultValue={defaultLiters} required dir="ltr" className={field} />
      </label>
      <label className="block text-lg font-semibold">
        {t("photoOptional")}
        <input name="photo" type="file" accept="image/*" capture="environment" className={field} />
      </label>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-lg font-medium text-red-700">{t(error)}</p>}
      <button disabled={pending}
        className="w-full rounded-3xl bg-emerald-600 py-6 text-3xl font-bold text-white shadow-sm active:bg-emerald-700 disabled:opacity-60">
        {pending ? t("sending") : t("iWatered")}
      </button>
    </form>
  );
}
