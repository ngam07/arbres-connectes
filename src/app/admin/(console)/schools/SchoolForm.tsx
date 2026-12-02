"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { translator, type Lang } from "@/lib/i18n/core";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { CoreAlert, CoreField, coreBtn, coreBtnGhost, coreInput } from "@/components/admin/core-ui";
import { CoreMapPickerLazy } from "@/components/admin/CoreMapPickerLazy";
import type { CoreFormState } from "@/lib/admin-core/form-state";

type City = { id: number; name: string; lat: number; lng: number };
type Initial = { id?: number; nameFr: string; nameAr: string; cityId: number | null; lat: number | null; lng: number | null; active: boolean };

export function SchoolForm({
  lang,
  cities,
  initial,
  action,
}: {
  lang: Lang;
  cities: City[];
  initial: Initial;
  action: (prev: CoreFormState, form: FormData) => Promise<CoreFormState>;
}) {
  const t = translator(adminCore, lang);
  const c = translator(common, lang);
  const [state, formAction, pending] = useActionState(action, null);
  const [cityId, setCityId] = useState<number | null>(initial.cityId ?? cities[0]?.id ?? null);
  const [lat, setLat] = useState(initial.lat?.toString() ?? "");
  const [lng, setLng] = useState(initial.lng?.toString() ?? "");
  // Clé de recentrage : ville choisie ou dernière saisie manuelle validée
  const [recenter, setRecenter] = useState(0);

  const city = cities.find((x) => x.id === cityId) ?? cities[0];
  const latN = Number(lat.replace(",", "."));
  const lngN = Number(lng.replace(",", "."));
  const value = lat && lng && Number.isFinite(latN) && Number.isFinite(lngN) && Math.abs(latN) <= 90 && Math.abs(lngN) <= 180
    ? { lat: latN, lng: lngN }
    : null;
  const err = (k: string) => (state?.fields?.[k] ? t(state.fields[k]!) : undefined);

  return (
    <form action={formAction} className="space-y-5">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {state?.error && <CoreAlert>{t(state.error, state.vars)}</CoreAlert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <CoreField label={t("schoolNameFr")} error={err("nameFr")}>
          <input name="nameFr" required minLength={2} maxLength={160} defaultValue={state?.values?.nameFr ?? initial.nameFr} dir="ltr" className={coreInput} />
        </CoreField>
        <CoreField label={t("schoolNameAr")} error={err("nameAr")}>
          <input name="nameAr" required minLength={2} maxLength={160} defaultValue={state?.values?.nameAr ?? initial.nameAr} dir="rtl" lang="ar" className={coreInput} />
        </CoreField>
        <CoreField label={t("city")} error={err("cityId")}>
          <select
            name="cityId"
            required
            value={cityId ?? ""}
            onChange={(e) => {
              setCityId(Number(e.target.value));
              setRecenter((n) => n + 1);
            }}
            className={coreInput}
          >
            {cities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </CoreField>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-gray-700">
          <input type="checkbox" name="active" defaultChecked={state?.values ? state.values.active === "on" : initial.active} className="size-4 accent-emerald-600" />
          {t("activeSchool")}
        </label>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-gray-700">{t("position")}</legend>
        <p className="text-xs text-gray-500">{t("mapHint")}</p>
        {city && (
          <CoreMapPickerLazy
            loadingLabel={t("mapLoading")}
            center={{ lat: city.lat, lng: city.lng }}
            value={value}
            recenterKey={recenter}
            onPick={(p) => {
              setLat(String(p.lat));
              setLng(String(p.lng));
            }}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <CoreField label={t("latitude")} error={err("lat")}>
            <input name="lat" required inputMode="decimal" dir="ltr" value={lat}
              onChange={(e) => setLat(e.target.value)} onBlur={() => setRecenter((n) => n + 1)} className={coreInput} />
          </CoreField>
          <CoreField label={t("longitude")} error={err("lng")}>
            <input name="lng" required inputMode="decimal" dir="ltr" value={lng}
              onChange={(e) => setLng(e.target.value)} onBlur={() => setRecenter((n) => n + 1)} className={coreInput} />
          </CoreField>
        </div>
      </fieldset>

      <div className="flex gap-2">
        <button disabled={pending} className={coreBtn}>{c("save")}</button>
        <Link href="/admin/schools" className={coreBtnGhost}>{c("cancel")}</Link>
      </div>
    </form>
  );
}
