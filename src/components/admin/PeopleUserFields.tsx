import { pick, translator, type Lang } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { adminShell } from "@/lib/i18n/dict/admin-shell";
import { peopleInput, peopleLabel } from "./PeopleUi";

type Values = {
  name: string;
  email: string;
  role: "super_admin" | "admin" | "team";
  whatsapp: string | null;
  lang: Lang;
  active: boolean;
  schoolIds: number[];
};

/** Champs du formulaire utilisateur de la console (création et modification). */
export function PeopleUserFields({
  lang,
  schools,
  values,
  withPassword = false,
}: {
  lang: Lang;
  schools: { id: number; nameFr: string; nameAr: string }[];
  values?: Values;
  withPassword?: boolean;
}) {
  const t = translator(adminPeople, lang);
  const s = translator(adminShell, lang);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block">
        <span className={peopleLabel}>{t("name")} *</span>
        <input name="name" required maxLength={120} defaultValue={values?.name} className={peopleInput} />
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("email")} *</span>
        <input name="email" type="email" required maxLength={200} defaultValue={values?.email} dir="ltr" className={`${peopleInput} text-start`} />
      </label>
      {withPassword && (
        <label className="block">
          <span className={peopleLabel}>{t("password")} *</span>
          <input name="password" type="password" required minLength={10} autoComplete="new-password" dir="ltr" className={peopleInput} />
          <span className="mt-1 block text-xs text-gray-500">{t("passwordHint")}</span>
        </label>
      )}
      <label className="block">
        <span className={peopleLabel}>{t("role")}</span>
        <select name="role" defaultValue={values?.role ?? "team"} className={peopleInput}>
          <option value="team">{s("roleTeam")}</option>
          <option value="admin">{s("roleAdmin")}</option>
          <option value="super_admin">{s("roleSuperAdmin")}</option>
        </select>
        <span className="mt-1 block text-xs text-gray-500">{t("roleHelp")}</span>
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("staffWhatsapp")}</span>
        <input name="whatsapp" maxLength={30} inputMode="tel" dir="ltr" defaultValue={values?.whatsapp ? `+${values.whatsapp}` : ""}
          className={`${peopleInput} text-start`} />
      </label>
      <label className="block">
        <span className={peopleLabel}>{t("lang")}</span>
        <select name="lang" defaultValue={values?.lang ?? "fr"} className={peopleInput}>
          <option value="fr">{t("langFr")}</option>
          <option value="ar">{t("langAr")}</option>
        </select>
      </label>
      <fieldset className="sm:col-span-2">
        <legend className={peopleLabel}>{t("allowedSchools")}</legend>
        <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-gray-200 p-2 sm:grid-cols-2">
          {schools.map((sc) => (
            <label key={sc.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="schoolIds" value={sc.id} defaultChecked={values?.schoolIds.includes(sc.id)}
                className="size-4 accent-emerald-600" />
              {pick(lang, sc.nameFr, sc.nameAr)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="active" value="1" defaultChecked={values?.active ?? true} className="size-4 accent-emerald-600" />
        {t("active")}
      </label>
    </div>
  );
}
