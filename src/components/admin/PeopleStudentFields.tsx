import { pick, translator, type Lang } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { peopleInput, peopleLabel } from "./PeopleUi";

/** Champs du formulaire collégien (création et modification). */
export function PeopleStudentFields({
  lang,
  schools,
  values,
}: {
  lang: Lang;
  schools: { id: number; nameFr: string; nameAr: string }[];
  values?: { schoolId: number; firstName: string; lastName: string; className: string | null; whatsapp: string; lang: Lang };
}) {
  const t = translator(adminPeople, lang);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className={peopleLabel}>{t("colSchool")} *</span>
        <select name="schoolId" required defaultValue={values?.schoolId ?? ""} className={peopleInput}>
          <option value="" disabled>{t("selectSchool")}</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>{pick(lang, s.nameFr, s.nameAr)}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("firstName")} *</span>
        <input name="firstName" required maxLength={80} defaultValue={values?.firstName} className={peopleInput} />
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("lastName")} *</span>
        <input name="lastName" required maxLength={80} defaultValue={values?.lastName} className={peopleInput} />
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("className")}</span>
        <input name="className" maxLength={40} defaultValue={values?.className ?? ""} className={peopleInput} />
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("whatsapp")} *</span>
        <input name="whatsapp" required maxLength={30} inputMode="tel" dir="ltr"
          defaultValue={values ? `+${values.whatsapp}` : ""} className={`${peopleInput} text-start`} />
        <span className="mt-1 block text-xs text-gray-500">{t("whatsappHint")}</span>
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("prefLang")}</span>
        <select name="lang" defaultValue={values?.lang ?? "fr"} className={peopleInput}>
          <option value="fr">{t("langFr")}</option>
          <option value="ar">{t("langAr")}</option>
        </select>
      </label>
    </div>
  );
}
