import Link from "next/link";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { formatNumber, pick, translator } from "@/lib/i18n/core";
import { CoreCard, CoreEmpty, CorePageHeader, CoreTable, coreBtn, coreTd } from "@/components/admin/core-ui";

export default async function SpeciesPage() {
  await requireStaff("admin");
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  const rows = await db.select().from(schema.species).orderBy(asc(schema.species.nameFr));
  const n = (v: number) => formatNumber(v, lang, 2);
  return (
    <div className="mx-auto max-w-6xl">
      <CorePageHeader
        title={t("speciesTitle")}
        subtitle={t("speciesSubtitle")}
        actions={<Link href="/admin/species/new" className={coreBtn}>+ {t("speciesNew")}</Link>}
      />
      <CoreCard>
        {rows.length === 0 ? (
          <CoreEmpty>{t("speciesEmpty")}</CoreEmpty>
        ) : (
          <CoreTable head={[c("species"), t("colWater"), t("colHot"), t("colCool"), t("colCo2"), t("statusLabel"), ""]}>
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-gray-50">
                <td className={coreTd}>
                  <p className="font-medium text-gray-900">{pick(lang, s.nameFr, s.nameAr)}</p>
                  <p className="text-xs text-gray-500">{lang === "ar" ? s.nameFr : s.nameAr}</p>
                </td>
                <td className={`${coreTd} tabular-nums`}>{n(s.waterLiters)} {c("liters")}</td>
                <td className={`${coreTd} tabular-nums`}>{t("everyNDays", { n: n(s.intervalDaysHot) })}</td>
                <td className={`${coreTd} tabular-nums`}>{t("everyNDays", { n: n(s.intervalDaysCool) })}</td>
                <td className={`${coreTd} tabular-nums`}>{n(s.co2KgPerYear)} kg</td>
                <td className={coreTd}>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${s.active ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600"}`}>
                    {s.active ? t("active") : t("inactive")}
                  </span>
                </td>
                <td className={`${coreTd} text-end`}>
                  <Link href={`/admin/species/${s.id}`} className="text-sm font-medium text-emerald-700 hover:underline">
                    {c("edit")}
                  </Link>
                </td>
              </tr>
            ))}
          </CoreTable>
        )}
      </CoreCard>
    </div>
  );
}
