"use client";

import { useActionState, useState } from "react";
import { translator, type Lang } from "@/lib/i18n/core";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { CoreAlert, CoreField, coreBtn, coreInput } from "@/components/admin/core-ui";
import type { CoreFormState } from "@/lib/admin-core/form-state";
import { createBatchAction, createTreeAction } from "../actions";

export type SpeciesOption = {
  id: number;
  name: string;
  waterLiters: number;
  intervalDaysHot: number;
  intervalDaysCool: number;
};
export type SchoolOption = { id: number; name: string };

type Props = { lang: Lang; schools: SchoolOption[]; species: SpeciesOption[]; defaultSchoolId: number | null };

function SchoolSelect({ lang, schools, defaultSchoolId, error, value }: Pick<Props, "lang" | "schools" | "defaultSchoolId"> & { error?: string; value?: string }) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  return (
    <CoreField label={c("school")} error={error}>
      <select name="schoolId" required defaultValue={value ?? defaultSchoolId ?? ""} className={coreInput}>
        <option value="" disabled>{t("chooseSchool")}</option>
        {schools.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </CoreField>
  );
}

/** Création d'un arbre : les valeurs d'arrosage se préremplissent quand l'espèce change. */
export function UnitTreeForm({ lang, schools, species, defaultSchoolId }: Props) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  const [state, action, pending] = useActionState<CoreFormState, FormData>(createTreeAction, null);
  const [vals, setVals] = useState({ speciesId: "", waterLiters: "", intervalDaysHot: "", intervalDaysCool: "" });
  const err = (k: string) => (state?.fields?.[k] ? t(state.fields[k]!) : undefined);

  function onSpecies(id: string) {
    const sp = species.find((s) => String(s.id) === id);
    setVals(
      sp
        ? { speciesId: id, waterLiters: String(sp.waterLiters), intervalDaysHot: String(sp.intervalDaysHot), intervalDaysCool: String(sp.intervalDaysCool) }
        : { ...vals, speciesId: id },
    );
  }

  const num = (name: "waterLiters" | "intervalDaysHot" | "intervalDaysCool") => (
    <CoreField label={t(name)} error={err(name)}>
      <input name={name} type="number" required min={name === "waterLiters" ? 0.1 : 0.25} step="any" dir="ltr"
        value={vals[name]} onChange={(e) => setVals({ ...vals, [name]: e.target.value })} className={coreInput} />
    </CoreField>
  );

  return (
    <form action={action} className="space-y-4" data-testid="unit-form">
      {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
      <SchoolSelect lang={lang} schools={schools} defaultSchoolId={defaultSchoolId} error={err("schoolId")} value={state?.values?.schoolId} />
      <CoreField label={c("species")} error={err("speciesId")}>
        <select name="speciesId" required value={vals.speciesId} onChange={(e) => onSpecies(e.target.value)} className={coreInput}>
          <option value="" disabled>{t("chooseSpecies")}</option>
          {species.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </CoreField>
      <fieldset className="rounded-xl bg-emerald-50/60 p-4">
        <legend className="sr-only">{t("wateringValues")}</legend>
        <p className="mb-3 text-xs text-emerald-900">{t("prefilledHint")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {num("waterLiters")}
          {num("intervalDaysHot")}
          {num("intervalDaysCool")}
        </div>
      </fieldset>
      <button disabled={pending} className={coreBtn}>{t("createTree")}</button>
    </form>
  );
}

/** Création en lot (1 à 200 arbres, valeurs de l'espèce). */
export function BatchTreeForm({ lang, schools, species, defaultSchoolId }: Props) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  const [state, action, pending] = useActionState<CoreFormState, FormData>(createBatchAction, null);
  const err = (k: string) => (state?.fields?.[k] ? t(state.fields[k]!) : undefined);
  return (
    <form action={action} className="space-y-4" data-testid="batch-form">
      {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
      <SchoolSelect lang={lang} schools={schools} defaultSchoolId={defaultSchoolId} error={err("schoolId")} value={state?.values?.schoolId} />
      <CoreField label={c("species")} error={err("speciesId")}>
        <select name="speciesId" required defaultValue={state?.values?.speciesId ?? ""} className={coreInput}>
          <option value="" disabled>{t("chooseSpecies")}</option>
          {species.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </CoreField>
      <CoreField label={t("quantity")} error={err("quantity")}>
        <input name="quantity" type="number" required min={1} max={200} step={1} defaultValue={state?.values?.quantity ?? 10} dir="ltr" className={coreInput} />
      </CoreField>
      <button disabled={pending} className={coreBtn}>{t("createBatch")}</button>
    </form>
  );
}
