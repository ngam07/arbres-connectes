"use client";

import { useActionState } from "react";
import Link from "next/link";
import { translator, type Lang } from "@/lib/i18n/core";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { CoreAlert, CoreField, coreBtn, coreBtnGhost, coreInput } from "@/components/admin/core-ui";
import type { CoreFormState } from "@/lib/admin-core/form-state";

type Initial = {
  id?: number;
  nameFr: string;
  nameAr: string;
  waterLiters: number | "";
  intervalDaysHot: number | "";
  intervalDaysCool: number | "";
  co2KgPerYear: number | "";
  active: boolean;
};

export function SpeciesForm({
  lang,
  initial,
  action,
}: {
  lang: Lang;
  initial: Initial;
  action: (prev: CoreFormState, form: FormData) => Promise<CoreFormState>;
}) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  const [state, formAction, pending] = useActionState(action, null);
  const err = (k: string) => (state?.fields?.[k] ? t(state.fields[k]!) : undefined);
  const num = (name: keyof Initial, label: Parameters<typeof t>[0], min: number, step = "any") => (
    <CoreField label={t(label)} error={err(name)}>
      <input name={name} type="number" required min={min} step={step} dir="ltr"
        defaultValue={state?.values?.[name] ?? (initial[name] as number | "")} className={coreInput} />
    </CoreField>
  );
  return (
    <form action={formAction} className="space-y-5">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <CoreField label={t("speciesNameFr")} error={err("nameFr")}>
          <input name="nameFr" required minLength={2} maxLength={120} defaultValue={state?.values?.nameFr ?? initial.nameFr} dir="ltr" className={coreInput} />
        </CoreField>
        <CoreField label={t("speciesNameAr")} error={err("nameAr")}>
          <input name="nameAr" required minLength={2} maxLength={120} defaultValue={state?.values?.nameAr ?? initial.nameAr} dir="rtl" lang="ar" className={coreInput} />
        </CoreField>
        {num("waterLiters", "waterLiters", 0.1)}
        {num("co2KgPerYear", "co2KgPerYear", 0)}
        {num("intervalDaysHot", "intervalDaysHot", 0.25)}
        {num("intervalDaysCool", "intervalDaysCool", 0.25)}
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" name="active" defaultChecked={state?.values ? state.values.active === "on" : initial.active} className="size-4 accent-emerald-600" />
        {t("speciesActive")}
      </label>
      <div className="flex gap-2">
        <button disabled={pending} className={coreBtn}>{c("save")}</button>
        <Link href="/admin/species" className={coreBtnGhost}>{c("cancel")}</Link>
      </div>
    </form>
  );
}
