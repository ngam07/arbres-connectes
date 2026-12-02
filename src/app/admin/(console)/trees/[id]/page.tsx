import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { activeSponsorshipWhere, getTreeState } from "@/lib/trees";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { formatDate, formatNumber, pick, translator } from "@/lib/i18n/core";
import { photoUrl } from "@/lib/uploads";
import { publicName, treeCode } from "@/lib/utils";
import { intParam } from "@/lib/admin-core/scope";
import { HealthBadge } from "@/components/HealthBadge";
import { CoreGrowthChart } from "@/components/admin/CoreGrowthChart";
import { CoreCard, CoreEmpty, CorePageHeader, CoreTable, coreBtnGhost, coreTd } from "@/components/admin/core-ui";
import { StaffWateringForm } from "@/components/admin/StaffWateringForm";
import { DeclareDeadForm, ReplaceForm, WateringValuesForm } from "./TreeForms";

export default async function TreePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStaff("team");
  const id = intParam((await params).id);
  if (!id) notFound();
  const state = await getTreeState(id);
  // Hors périmètre : on répond « introuvable » (on ne révèle pas l'existence de l'arbre).
  if (!state || !canAccessSchool(user, state.schoolId)) notFound();

  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);

  const [[tree], [school], waterings, photos, sponsors, [replacement]] = await Promise.all([
    db.select().from(schema.trees).where(eq(schema.trees.id, id)).limit(1),
    db.select().from(schema.schools).where(eq(schema.schools.id, state.schoolId)).limit(1),
    db
      .select({
        id: schema.waterings.id,
        wateredAt: schema.waterings.wateredAt,
        liters: schema.waterings.liters,
        photo: schema.waterings.photo,
        offline: schema.waterings.offline,
        firstName: schema.students.firstName,
        lastName: schema.students.lastName,
        staffName: schema.staffUsers.name,
      })
      .from(schema.waterings)
      .leftJoin(schema.students, eq(schema.students.id, schema.waterings.studentId))
      .leftJoin(schema.staffUsers, eq(schema.staffUsers.id, schema.waterings.staffId))
      .where(eq(schema.waterings.treeId, id))
      .orderBy(desc(schema.waterings.wateredAt))
      .limit(100),
    db.select().from(schema.monthlyPhotos).where(eq(schema.monthlyPhotos.treeId, id)).orderBy(asc(schema.monthlyPhotos.month)),
    db
      .select({
        id: schema.sponsorships.id,
        temporary: schema.sponsorships.temporary,
        endsAt: schema.sponsorships.endsAt,
        firstName: schema.students.firstName,
        lastName: schema.students.lastName,
        className: schema.students.className,
      })
      .from(schema.sponsorships)
      .innerJoin(schema.students, eq(schema.students.id, schema.sponsorships.studentId))
      .where(activeSponsorshipWhere(id)),
    db.select({ id: schema.trees.id }).from(schema.trees).where(eq(schema.trees.replacesTreeId, id)).limit(1),
  ]);
  if (!tree || !school) notFound();

  const alive = state.status === "alive";
  const label = state.status === "replaced" ? t("statusReplaced") : undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <CorePageHeader
        title={t("treeTitle", { code: state.code })}
        subtitle={`${pick(lang, state.speciesFr, state.speciesAr)} · ${pick(lang, school.nameFr, school.nameAr)} · ${t("plantedOn", { date: formatDate(state.plantedAt, lang) })}`}
        back={{ href: `/admin/trees?school=${school.id}`, label: c("back") }}
        actions={
          alive && (
            <a href={`/api/admin/trees/qr-pdf?ids=${id}`} target="_blank" rel="noopener" className={coreBtnGhost}>
              {t("qrSingle")}
            </a>
          )
        }
      />

      {/* Liens de remplacement : l'historique reste consultable sur l'ancien arbre */}
      {(tree.replacesTreeId || replacement) && (
        <div className="flex flex-wrap gap-3 text-sm">
          {tree.replacesTreeId && (
            <Link href={`/admin/trees/${tree.replacesTreeId}`} className="rounded-full bg-white px-3 py-1 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50">
              {t("replacesTree", { code: treeCode(tree.replacesTreeId) })}
            </Link>
          )}
          {replacement && (
            <Link href={`/admin/trees/${replacement.id}`} className="rounded-full bg-white px-3 py-1 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50" data-testid="replaced-by">
              {t("replacedBy", { code: treeCode(replacement.id) })}
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <CoreCard>
          <p className="text-sm text-gray-500">{t("colHealth")}</p>
          <div className="mt-2" data-testid="tree-health"><HealthBadge health={state.health} lang={lang} label={label} /></div>
          {tree.deadAt && <p className="mt-2 text-xs text-gray-500">{t("deadOn", { date: formatDate(tree.deadAt, lang) })}</p>}
        </CoreCard>
        <CoreCard>
          <p className="text-sm text-gray-500">{t("lastWatering")}</p>
          <p className="mt-1 font-medium">{state.lastWateredAt ? formatDate(state.lastWateredAt, lang, true) : t("never")}</p>
        </CoreCard>
        <CoreCard>
          <p className="text-sm text-gray-500">{t("nextWatering")}</p>
          <p className="mt-1 font-medium">{alive ? formatDate(state.nextDueAt, lang, true) : "—"}</p>
          {alive && (
            <p className="mt-1 text-xs text-gray-500">
              {state.canWaterNow ? t("canWaterNow") : state.nextAllowedAt ? t("canWaterFrom", { date: formatDate(state.nextAllowedAt, lang, true) }) : null}
            </p>
          )}
        </CoreCard>
      </div>

      {(tree.deadPhoto || tree.deadNote) && (
        <CoreCard title={t("deadOn", { date: formatDate(tree.deadAt ?? tree.createdAt, lang) })}>
          <div className="flex flex-wrap items-start gap-4">
            {tree.deadPhoto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl(tree.deadPhoto)!} alt={t("deadPhotoAlt")} className="h-40 w-40 rounded-xl object-cover ring-1 ring-black/5" />
            )}
            {tree.deadNote && (
              <p className="text-sm text-gray-700"><span className="font-medium">{t("deadNoteLabel")} : </span><bdi>{tree.deadNote}</bdi></p>
            )}
          </div>
        </CoreCard>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <CoreCard title={t("growthTitle")} hint={t("growthHint")}>
            {photos.length === 0 ? (
              <CoreEmpty>{t("growthEmpty")}</CoreEmpty>
            ) : (
              <CoreGrowthChart points={photos.map((p) => ({ month: p.month, heightCm: p.heightCm }))} lang={lang} ariaLabel={t("growthAria")} unit={c("cm")} />
            )}
          </CoreCard>

          <CoreCard title={t("wateringHistory")}>
            {alive && (
              <div className="mb-4">
                <StaffWateringForm treeId={id} defaultLiters={state.waterLiters} lang={lang} />
              </div>
            )}
            {waterings.length === 0 ? (
              <CoreEmpty>{t("wateringEmpty")}</CoreEmpty>
            ) : (
              <CoreTable head={[t("colDate"), t("colBy"), t("colLiters"), t("colPhoto")]}>
                {waterings.map((w) => (
                  <tr key={w.id}>
                    <td className={coreTd}>
                      {formatDate(w.wateredAt, lang, true)}
                      {w.offline && <span className="ms-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">{t("offlineTag")}</span>}
                    </td>
                    <td className={coreTd}><bdi>{w.firstName ? publicName(w.firstName, w.lastName) : (w.staffName ?? "—")}</bdi></td>
                    <td className={`${coreTd} tabular-nums`}>{formatNumber(w.liters, lang, 1)}</td>
                    <td className={coreTd}>
                      {w.photo ? (
                        <a href={photoUrl(w.photo)!} target="_blank" rel="noopener" className="text-emerald-700 hover:underline">{t("viewPhoto")}</a>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </CoreTable>
            )}
          </CoreCard>

          <CoreCard title={t("monthlyPhotos")}>
            {photos.length === 0 ? (
              <CoreEmpty>{t("monthlyEmpty")}</CoreEmpty>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[...photos].reverse().map((p) => (
                  <li key={p.id} className="overflow-hidden rounded-xl ring-1 ring-black/5">
                    <a href={photoUrl(p.photo)!} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl(p.photo)!} alt={`${t("noPhotoAlt")} ${p.month}`} className="aspect-square w-full object-cover" />
                    </a>
                    <p className="flex justify-between px-2 py-1 text-xs text-gray-600">
                      <span dir="ltr">{p.month}</span>
                      <span>{t("heightCm", { n: formatNumber(p.heightCm, lang, 1) })}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CoreCard>
        </div>

        <div className="space-y-6">
          <CoreCard
            title={t("sponsorsTitle")}
            actions={<Link href="/admin/students" className="text-sm font-medium text-emerald-700 hover:underline">{t("manageSponsors")}</Link>}
          >
            {sponsors.length === 0 ? (
              <CoreEmpty>{t("sponsorsEmpty")}</CoreEmpty>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm" data-testid="sponsors">
                {sponsors.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-medium"><bdi>{publicName(s.firstName, s.lastName)}</bdi>{s.className ? <> · <bdi>{s.className}</bdi></> : null}</span>
                    {s.temporary && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
                        {t("temporary")}{s.endsAt ? ` · ${t("untilDate", { date: formatDate(s.endsAt, lang) })}` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CoreCard>

          {alive && (
            <CoreCard title={t("wateringValues")}>
              <WateringValuesForm lang={lang} treeId={id} initial={{ waterLiters: tree.waterLiters, intervalDaysHot: tree.intervalDaysHot, intervalDaysCool: tree.intervalDaysCool }} />
            </CoreCard>
          )}

          {state.status !== "replaced" && (
            <CoreCard title={t("actions")}>
              <div className="space-y-3">
                {alive && <DeclareDeadForm lang={lang} treeId={id} />}
                <ReplaceForm lang={lang} treeId={id} alive={alive} />
              </div>
            </CoreCard>
          )}
        </div>
      </div>
    </div>
  );
}
