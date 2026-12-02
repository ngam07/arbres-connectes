import Link from "next/link";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff, schoolFilter } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { formatNumber, pick, translator } from "@/lib/i18n/core";
import { CoreCard, CoreEmpty, CorePageHeader, CoreTable, coreBtn, coreTd } from "@/components/admin/core-ui";

export default async function SchoolsPage() {
  const user = await requireStaff("team");
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  const canEdit = user.role !== "team";

  const rows = await db
    .select({
      id: schema.schools.id,
      nameFr: schema.schools.nameFr,
      nameAr: schema.schools.nameAr,
      lat: schema.schools.lat,
      lng: schema.schools.lng,
      active: schema.schools.active,
      cityFr: schema.cities.nameFr,
      cityAr: schema.cities.nameAr,
      trees: sql<number>`(select count(*)::int from trees tr where tr.school_id = ${schema.schools.id} and tr.status = 'alive')`,
    })
    .from(schema.schools)
    .innerJoin(schema.cities, eq(schema.cities.id, schema.schools.cityId))
    .where(schoolFilter(user))
    .orderBy(asc(schema.schools.nameFr));

  return (
    <div className="mx-auto max-w-6xl">
      <CorePageHeader
        title={t("schoolsTitle")}
        subtitle={t("schoolsSubtitle")}
        actions={canEdit && <Link href="/admin/schools/new" className={coreBtn}>+ {t("schoolNew")}</Link>}
      />
      <CoreCard>
        {rows.length === 0 ? (
          <CoreEmpty>{t("schoolsEmpty")}</CoreEmpty>
        ) : (
          <CoreTable head={[c("school"), t("city"), t("position"), t("treesCount"), t("statusLabel"), ""]}>
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-gray-50">
                <td className={coreTd}>
                  <p className="font-medium text-gray-900">{pick(lang, s.nameFr, s.nameAr)}</p>
                  <p className="text-xs text-gray-500">{lang === "ar" ? s.nameFr : s.nameAr}</p>
                </td>
                <td className={coreTd}>{pick(lang, s.cityFr, s.cityAr)}</td>
                <td className={`${coreTd} font-mono text-xs text-gray-600`} dir="ltr">
                  {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
                </td>
                <td className={`${coreTd} tabular-nums`}>
                  <Link href={`/admin/trees?school=${s.id}`} className="text-emerald-700 hover:underline">
                    {formatNumber(s.trees, lang)}
                  </Link>
                </td>
                <td className={coreTd}>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${s.active ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600"}`}>
                    {s.active ? t("active") : t("inactive")}
                  </span>
                </td>
                <td className={`${coreTd} text-end`}>
                  {canEdit && (
                    <Link href={`/admin/schools/${s.id}`} className="text-sm font-medium text-emerald-700 hover:underline">
                      {c("edit")}
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </CoreTable>
        )}
      </CoreCard>
    </div>
  );
}
