import Link from "next/link";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff, schoolFilter } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { pick, translator } from "@/lib/i18n/core";
import { treeCode } from "@/lib/utils";
import { intParam, treeScope } from "@/lib/admin-core/scope";
import { CoreAlert, CoreCard, CorePageHeader, coreBtn, coreBtnGhost } from "@/components/admin/core-ui";
import { BatchTreeForm, UnitTreeForm } from "./TreeCreateForms";

export default async function NewTreesPage({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const user = await requireStaff("team");
  const sp = await searchParams;
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);

  const schools = await db
    .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr })
    .from(schema.schools)
    .where(and(eq(schema.schools.active, true), schoolFilter(user)))
    .orderBy(asc(schema.schools.nameFr));
  const species = await db
    .select()
    .from(schema.species)
    .where(eq(schema.species.active, true))
    .orderBy(asc(schema.species.nameFr));

  // Retour d'une création en lot : ?batch=12,13,14 (seulement les arbres visibles par l'utilisateur)
  const batchIds = (typeof sp.batch === "string" ? sp.batch.split(",") : [])
    .map((x) => intParam(x))
    .filter((x): x is number => x !== null)
    .slice(0, 200);
  const batch = batchIds.length
    ? await db
        .select({ id: schema.trees.id })
        .from(schema.trees)
        .where(and(inArray(schema.trees.id, batchIds), treeScope(user)))
        .orderBy(asc(schema.trees.id))
    : [];

  const schoolId = intParam(sp.school);
  const props = {
    lang,
    schools: schools.map((s) => ({ id: s.id, name: pick(lang, s.nameFr, s.nameAr) })),
    species: species.map((s) => ({
      id: s.id,
      name: pick(lang, s.nameFr, s.nameAr),
      waterLiters: s.waterLiters,
      intervalDaysHot: s.intervalDaysHot,
      intervalDaysCool: s.intervalDaysCool,
    })),
    defaultSchoolId: schoolId && schools.some((s) => s.id === schoolId) ? schoolId : null,
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <CorePageHeader title={t("newTreesTitle")} back={{ href: "/admin/trees", label: c("back") }} />

      {batch.length > 0 && (
        <CoreAlert tone="success">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span data-testid="batch-done">
              {t("batchDone", { n: batch.length, from: treeCode(batch[0].id), to: treeCode(batch[batch.length - 1].id) })}
            </span>
            <span className="flex gap-2">
              <a href={`/api/admin/trees/qr-pdf?ids=${batch.map((b) => b.id).join(",")}`} target="_blank" rel="noopener"
                className={coreBtn} data-testid="batch-print">
                {t("printQr")}
              </a>
              <Link href="/admin/trees" className={coreBtnGhost}>{t("treesTitle")}</Link>
            </span>
          </div>
        </CoreAlert>
      )}

      {schools.length === 0 ? (
        <CoreAlert tone="info">{t("noSchoolYet")}</CoreAlert>
      ) : species.length === 0 ? (
        <CoreAlert tone="info">{t("noSpeciesYet")}</CoreAlert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <CoreCard title={t("unitTitle")} hint={t("unitHint")}>
            <UnitTreeForm {...props} />
          </CoreCard>
          <CoreCard title={t("batchTitle")} hint={t("batchHint")}>
            <BatchTreeForm {...props} />
          </CoreCard>
        </div>
      )}
    </div>
  );
}
