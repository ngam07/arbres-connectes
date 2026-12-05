import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import { getSettings } from "@/lib/settings";
import { translator } from "@/lib/i18n/core";
import { common } from "@/lib/i18n/dict/common";
import { SETTING_BOUNDS, type NumericSettingKey } from "@/lib/people/settings-form";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import { PeopleCard, PeoplePageHeader, peopleInput, peopleLabel } from "@/components/admin/PeopleUi";
import { saveSettingsAction } from "./actions";

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export default async function SettingsPage() {
  await requireStaff("admin");
  const { t, lang } = await getT(adminPeople);
  const c = translator(common, lang);
  const s = await getSettings();

  const num = (key: NumericSettingKey) => (
    <label className="block" key={key}>
      <span className={peopleLabel}>{t(key)}</span>
      <input name={key} type="number" required step={1} min={SETTING_BOUNDS[key][0]} max={SETTING_BOUNDS[key][1]}
        defaultValue={s[key]} dir="ltr" className={`${peopleInput} max-w-40`} />
    </label>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PeoplePageHeader title={t("settingsTitle")} intro={t("settingsHelp")} />
      <PeopleActionForm action={saveSettingsAction} lang={lang} submitLabel={c("save")} testId="settings-form">
        <PeopleCard title={t("secSeasons")}>
          <fieldset>
            <legend className={peopleLabel}>{t("hotSeasonMonths")}</legend>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 md:grid-cols-6">
              {MONTHS.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="hotSeasonMonths" value={m} defaultChecked={s.hotSeasonMonths.includes(m)}
                    className="size-4 accent-emerald-600" />
                  {t(`month${m}` as PeopleKey)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="mt-4 block">
            <span className={peopleLabel}>{t("timezone")}</span>
            <input name="timezone" required maxLength={60} defaultValue={s.timezone} dir="ltr" className={`${peopleInput} max-w-xs`} />
          </label>
        </PeopleCard>
        <PeopleCard title={t("secWatering")}>
          <div className="grid gap-4 sm:grid-cols-2">
            {num("earlyWindowHours")}
            {num("offlineMaxAgeHours")}
            {num("lateAfterHours")}
            {num("criticalAfterHours")}
          </div>
        </PeopleCard>
        <PeopleCard title={t("secPhotos")}>
          <div className="grid gap-4 sm:grid-cols-3">
            {num("photoReminderDay")}
            {num("photoRelaunchDay")}
            {num("photoAdminDay")}
          </div>
        </PeopleCard>
        <PeopleCard title={t("secScore")}>
          <p className="mb-3 text-sm text-gray-600">{t("scoreHelp")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {num("scoreOnTime")}
            {num("scoreLate")}
            {num("scoreVeryLate")}
            {num("scoreMonthlyPhoto")}
          </div>
        </PeopleCard>
        <PeopleCard title={t("secMessages")}>
          <div className="grid gap-4 sm:grid-cols-2">
            {num("deliveryFailThreshold")}
            {num("maxMessagesPerDay")}
            {num("quietHoursStart")}
            {num("quietHoursEnd")}
            <label className="block">
              <span className={peopleLabel}>{t("adminWhatsapps")}</span>
              <textarea name="adminWhatsapps" rows={3} dir="ltr" defaultValue={s.adminWhatsapps.map((p) => `+${p}`).join("\n")}
                className={`${peopleInput} text-start`} />
            </label>
            <label className="block">
              <span className={peopleLabel}>{t("weeklySummaryEmails")}</span>
              <textarea name="weeklySummaryEmails" rows={3} dir="ltr" defaultValue={s.weeklySummaryEmails.join("\n")}
                className={`${peopleInput} text-start`} />
            </label>
          </div>
        </PeopleCard>
      </PeopleActionForm>
    </div>
  );
}
