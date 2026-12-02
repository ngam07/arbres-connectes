"use client";

import { useActionState } from "react";
import { translator, type Lang } from "@/lib/i18n/core";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { CoreAlert, CoreField, coreBtn, coreBtnDanger, coreBtnGhost, coreInput } from "@/components/admin/core-ui";
import type { CoreFormState } from "@/lib/admin-core/form-state";
import { declareDeadAction, replaceTreeAction, updateWateringAction } from "../actions";

type Watering = { waterLiters: number; intervalDaysHot: number; intervalDaysCool: number };

export function WateringValuesForm({ lang, treeId, initial }: { lang: Lang; treeId: number; initial: Watering }) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  const [state, action, pending] = useActionState<CoreFormState, FormData>(updateWateringAction, null);
  const err = (k: string) => (state?.fields?.[k] ? t(state.fields[k]!) : undefined);
  return (
    <form action={action} className="space-y-3" data-testid="watering-form">
      <input type="hidden" name="id" value={treeId} />
      {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
      {state?.success && <CoreAlert tone="success">{t(state.success)}</CoreAlert>}
      <div className="grid gap-3">
        {(["waterLiters", "intervalDaysHot", "intervalDaysCool"] as const).map((k) => (
          <CoreField key={k} label={t(k)} error={err(k)}>
            <input name={k} type="number" required min={k === "waterLiters" ? 0.1 : 0.25} step="any" dir="ltr"
              defaultValue={state?.values?.[k] ?? initial[k]} className={coreInput} />
          </CoreField>
        ))}
      </div>
      <button disabled={pending} className={coreBtn}>{c("save")}</button>
    </form>
  );
}

function PhotoAndNote({ lang, error, requirePhoto = true }: { lang: Lang; error?: string; requirePhoto?: boolean }) {
  const t = translator(adminCore, lang);
  return (
    <>
      {requirePhoto && (
        <CoreField label={t("photo")} error={error}>
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" required
            className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-gray-200" />
        </CoreField>
      )}
      <CoreField label={t("note")}>
        <textarea name="note" maxLength={500} rows={2} className={coreInput} />
      </CoreField>
    </>
  );
}

export function DeclareDeadForm({ lang, treeId }: { lang: Lang; treeId: number }) {
  const t = translator(adminCore, lang);
  const [state, action, pending] = useActionState<CoreFormState, FormData>(declareDeadAction, null);
  return (
    <details className="group rounded-xl ring-1 ring-red-200" data-testid="dead-details">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-red-700 marker:hidden">
        {t("declareDead")}
      </summary>
      <form action={action} className="space-y-3 border-t border-red-100 p-4" data-testid="dead-form">
        <input type="hidden" name="id" value={treeId} />
        <p className="text-xs text-gray-600">{t("declareDeadHint")}</p>
        {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
        <PhotoAndNote lang={lang} error={state?.fields?.photo ? t(state.fields.photo) : undefined} />
        <button disabled={pending} className={coreBtnDanger}>{t("confirmDead")}</button>
      </form>
    </details>
  );
}

export function ReplaceForm({ lang, treeId, alive }: { lang: Lang; treeId: number; alive: boolean }) {
  const t = translator(adminCore, lang);
  const [state, action, pending] = useActionState<CoreFormState, FormData>(replaceTreeAction, null);
  return (
    <details className="rounded-xl ring-1 ring-gray-200" data-testid="replace-details">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-gray-800 marker:hidden">
        {t("replace")}
      </summary>
      <form action={action} className="space-y-3 border-t border-gray-100 p-4" data-testid="replace-form">
        <input type="hidden" name="id" value={treeId} />
        <p className="text-xs text-gray-600">{t("replaceHint")}</p>
        {alive && <p className="text-xs text-amber-800">{t("replaceAliveHint")}</p>}
        {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}
        <PhotoAndNote lang={lang} requirePhoto={alive} error={state?.fields?.photo ? t(state.fields.photo) : undefined} />
        <button disabled={pending} className={coreBtnGhost}>{t("confirmReplace")}</button>
      </form>
    </details>
  );
}
