"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { monthlyPhotoAction } from "@/app/app/(espace)/arbre/[id]/photo/actions";
import { translator, type Lang } from "@/lib/i18n/core";
import { app, type AppKey } from "@/lib/i18n/dict/app";
import type { MonthlyPhotoError } from "@/lib/monthly-photo-service";
import { shrinkPhoto } from "./offline-queue";

const ERR: Record<MonthlyPhotoError, AppKey> = {
  invalid: "errGeneric",
  height: "errHeight",
  photo_missing: "errPhotoMissing",
  photo_too_large: "errPhotoTooLarge",
  photo_bad_type: "errPhotoBadType",
  not_sponsor: "notYourTree",
  dead: "deadTree",
  already: "errAlready",
  error: "errGeneric",
};

/** Formulaire de la photo du mois : photo obligatoire + hauteur en cm (10–1500). */
export function MonthlyPhotoForm({ lang, treeId }: { lang: Lang; treeId: number }) {
  const t = translator(app, lang);
  const [pending, start] = useTransition();
  const [error, setError] = useState<AppKey | null>(null);
  const [done, setDone] = useState(false);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = (form.elements.namedItem("photo") as HTMLInputElement).files?.[0];
    const height = Number((form.elements.namedItem("heightCm") as HTMLInputElement).value);
    if (!file) return setError("errPhotoMissing");
    if (!(height >= 10 && height <= 1500)) return setError("errHeight");
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.set("treeId", String(treeId));
      fd.set("heightCm", String(height));
      const blob = await shrinkPhoto(file);
      fd.set("photo", new File([blob], "photo.jpg", { type: blob.type || "image/jpeg" }));
      try {
        const r = await monthlyPhotoAction(fd);
        if (r.ok) setDone(true);
        else setError(ERR[r.error]);
      } catch {
        setError("errGeneric");
      }
    });
  }

  if (done) {
    return (
      <div className="space-y-4 text-center">
        <p role="status" className="rounded-2xl bg-emerald-50 p-5 text-xl font-bold text-emerald-800">{t("monthlyOk")}</p>
        <Link href={`/app/arbre/${treeId}`} className="block rounded-2xl bg-emerald-600 py-4 text-xl font-semibold text-white">
          {t("seeTree")}
        </Link>
      </div>
    );
  }

  const field = "mt-2 block w-full rounded-2xl border-2 border-gray-300 bg-white px-4 py-3 text-xl focus:border-emerald-600 focus:outline-none";
  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <label className="block text-lg font-semibold">
        {t("photoRequired")}
        <input name="photo" type="file" accept="image/*" capture="environment" required className={field} />
      </label>
      <label className="block text-lg font-semibold">
        {t("height")}
        <input name="heightCm" type="number" inputMode="numeric" min={10} max={1500} step={1} required dir="ltr" className={field} />
      </label>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-lg font-medium text-red-700">{t(error)}</p>}
      <button disabled={pending}
        className="w-full rounded-2xl bg-emerald-600 py-5 text-2xl font-bold text-white active:bg-emerald-700 disabled:opacity-60">
        {pending ? t("sending") : t("send")}
      </button>
    </form>
  );
}
