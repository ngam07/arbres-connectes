import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff, schoolFilter } from "@/lib/auth/dal";
import { getTreeStates } from "@/lib/trees";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { formatDate, formatNumber, pick, translator } from "@/lib/i18n/core";
import type { TreeHealth } from "@/lib/domain/watering";
import { intParam, treeScope } from "@/lib/admin-core/scope";
import { HealthBadge } from "@/components/HealthBadge";
import { CoreSelectAll } from "@/components/admin/CoreSelectAll";
import { CoreCard, CoreEmpty, CorePageHeader, CoreTable, coreBtn, coreBtnGhost, coreInput, coreTd } from "@/components/admin/core-ui";

const HEALTHS: TreeHealth[] = ["green", "orange", "red", "dead"];
const QR_FORM = "qr-print";

export default async function TreesPage({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const user = await requireStaff("team");
  const sp = await searchParams;
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);

  const schoolId = intParam(sp.school);
  const speciesId = intParam(sp.species);
  const healthQ = typeof sp.health === "string" && (HEALTHS as string[]).includes(sp.health) ? (sp.health as TreeHealth) : null;

  const [schools, species] = await Promise.all([
    db.select().from(schema.schools).where(schoolFilter(user)).orderBy(asc(schema.schools.nameFr)),
    db.select().from(schema.species).orderBy(asc(schema.species.nameFr)),
  ]);
  const schoolName = new Map(schools.map((s) => [s.id, pick(lang, s.nameFr, s.nameAr)]));

  const states = await getTreeStates(
    and(
      treeScope(user),
      schoolId ? eq(schema.trees.schoolId, schoolId) : undefined,
      speciesId ? eq(schema.trees.speciesId, speciesId) : undefined,
    ),
  );
  const rows = healthQ ? states.filter((s) => s.health === healthQ) : states;
  const healthLabel = { green: c("healthGreen"), orange: c("healthOrange"), red: c("healthRed"), dead: c("healthDead") };

  return (
    <div className="mx-auto max-w-7xl">
      <CorePageHeader
        title={t("treesTitle")}
        subtitle={t("treesSubtitle", { n: formatNumber(rows.length, lang) })}
        actions={
          <>
            {schoolId && (
              <a href={`/api/admin/trees/qr-pdf?schoolId=${schoolId}`} target="_blank" rel="noopener" className={coreBtnGhost}>
                {t("printSchoolQr")}
              </a>
            )}
            <Link href={`/admin/trees/new${schoolId ? `?school=${schoolId}` : ""}`} className={coreBtn}>+ {t("treeNew")}</Link>
          </>
        }
      />

      <CoreCard className="mb-4">
        <form method="get" className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">{c("school")}</span>
            <select name="school" defaultValue={schoolId ?? ""} className={coreInput}>
              <option value="">{t("all")}</option>
              {schools.map((s) => <option key={s.id} value={s.id}>{schoolName.get(s.id)}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">{c("species")}</span>
            <select name="species" defaultValue={speciesId ?? ""} className={coreInput}>
              <option value="">{t("all")}</option>
              {species.map((s) => <option key={s.id} value={s.id}>{pick(lang, s.nameFr, s.nameAr)}</option>)}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-gray-700">{t("healthFilter")}</span>
            <select name="health" defaultValue={healthQ ?? ""} className={coreInput}>
              <option value="">{t("all")}</option>
              {HEALTHS.map((h) => <option key={h} value={h}>{healthLabel[h]}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button className={coreBtn}>{t("filter")}</button>
            <Link href="/admin/trees" className={coreBtnGhost}>{t("reset")}</Link>
          </div>
        </form>
      </CoreCard>

      <CoreCard>
        {/* Formulaire d'impression : les cases à cocher du tableau y sont rattachées via l'attribut form */}
        <form id={QR_FORM} method="get" action="/api/admin/trees/qr-pdf" target="_blank" className="mb-3">
          <button className={coreBtnGhost} data-testid="print-selected">{t("printSelectedQr")}</button>
        </form>
        {rows.length === 0 ? (
          <CoreEmpty>{t("treesEmpty")}</CoreEmpty>
        ) : (
          <CoreTable
            head={[
              <CoreSelectAll key="all" formId={QR_FORM} name="ids" label={t("selectAll")} />,
              t("colCode"), c("species"), c("school"), t("colHealth"), t("colLastWatering"), t("colNextWatering"), t("colSponsors"),
            ]}
          >
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className={coreTd}>
                  {r.status === "alive" && (
                    <input type="checkbox" form={QR_FORM} name="ids" value={r.id} aria-label={r.code} className="size-4 accent-emerald-600" />
                  )}
                </td>
                <td className={coreTd}>
                  <Link href={`/admin/trees/${r.id}`} className="font-mono font-semibold text-emerald-800 hover:underline" dir="ltr">
                    {r.code}
                  </Link>
                </td>
                <td className={coreTd}>{pick(lang, r.speciesFr, r.speciesAr)}</td>
                <td className={coreTd}>{schoolName.get(r.schoolId)}</td>
                <td className={coreTd}>
                  <HealthBadge health={r.health} lang={lang} label={r.status === "replaced" ? t("statusReplaced") : undefined} />
                </td>
                <td className={`${coreTd} text-gray-600`}>
                  {r.lastWateredAt ? formatDate(r.lastWateredAt, lang, true) : t("never")}
                </td>
                <td className={`${coreTd} text-gray-600`}>{r.status === "alive" ? formatDate(r.nextDueAt, lang, true) : "—"}</td>
                <td className={`${coreTd} tabular-nums`}>{formatNumber(r.sponsorCount, lang)}</td>
              </tr>
            ))}
          </CoreTable>
        )}
      </CoreCard>
    </div>
  );
}
