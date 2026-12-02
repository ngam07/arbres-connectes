"use client";

import { translator, type Lang } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { staffWateringAction } from "@/app/admin/(console)/students/actions-watering";
import { PeopleActionForm } from "./PeopleActionForm";

/**
 * « Enregistrer un arrosage (équipe) » — à placer dans la fiche arbre de la console.
 * Usage : <StaffWateringForm treeId={tree.id} defaultLiters={tree.waterLiters} lang={lang} />
 * Les contrôles (périmètre collège, canWater, heure serveur, audit) sont faits côté serveur.
 */
export function StaffWateringForm({ treeId, defaultLiters, lang }: { treeId: number; defaultLiters: number; lang: Lang }) {
  const t = translator(adminPeople, lang);
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <h2 className="text-base font-semibold">{t("staffWaterTitle")}</h2>
      <p className="mt-1 text-sm text-gray-600">{t("staffWaterHelp")}</p>
      <PeopleActionForm action={staffWateringAction} lang={lang} submitLabel={t("staffWaterSubmit")} className="mt-4"
        testId="staff-watering-form">
        <input type="hidden" name="treeId" value={treeId} />
        <label className="block max-w-40">
          <span className="mb-1 block text-sm font-medium text-gray-700">{t("liters")}</span>
          <input name="liters" type="number" step="any" min="0.1" max="500" defaultValue={defaultLiters} dir="ltr"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none" />
        </label>
      </PeopleActionForm>
    </div>
  );
}
