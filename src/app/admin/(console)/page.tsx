import Link from "next/link";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff, schoolFilter } from "@/lib/auth/dal";
import { getTreeStates } from "@/lib/trees";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { formatDate, formatNumber, pick } from "@/lib/i18n/core";
import { treeScope } from "@/lib/admin-core/scope";
import { HealthBadge } from "@/components/HealthBadge";
import { CoreAlert, CoreCard, CoreEmpty, CoreKpi, CorePageHeader } from "@/components/admin/core-ui";

// Tableau de bord de la console (issue #2) — limité au périmètre de l'utilisateur.
export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const user = await requireStaff("team");
  const sp = await searchParams;
  const { t, lang } = await getT(adminCore);
  const scope = treeScope(user);

  const [states, schools, [w7]] = await Promise.all([
    getTreeStates(scope),
    db.select().from(schema.schools).where(schoolFilter(user)).orderBy(asc(schema.schools.nameFr)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        liters: sql<number>`coalesce(sum(${schema.waterings.liters}), 0)::float`,
      })
      .from(schema.waterings)
      .innerJoin(schema.trees, eq(schema.trees.id, schema.waterings.treeId))
      .where(and(sql`${schema.waterings.wateredAt} >= now() - interval '7 days'`, scope)),
  ]);

  const alive = states.filter((s) => s.status === "alive");
  const count = (h: string) => alive.filter((s) => s.health === h).length;
  const dead = states.length - alive.length;

  // Classement : part des arbres vivants au vert, par collège
  const ranking = schools
    .map((s) => {
      const mine = alive.filter((x) => x.schoolId === s.id);
      const green = mine.filter((x) => x.health === "green").length;
      return { id: s.id, name: pick(lang, s.nameFr, s.nameAr), total: mine.length, green, rate: mine.length ? green / mine.length : 0 };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.rate - a.rate || b.total - a.total);
  const schoolName = new Map(schools.map((s) => [s.id, pick(lang, s.nameFr, s.nameAr)]));

  // Arbres en rouge, du plus ancien retard au plus récent
  const red = alive.filter((s) => s.health === "red").sort((a, b) => a.nextDueAt.getTime() - b.nextDueAt.getTime());
  const n = (v: number) => formatNumber(v, lang);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <CorePageHeader title={t("dashTitle")} subtitle={t("dashSubtitle")} />
      {sp.forbidden && <CoreAlert>{t("forbiddenNotice")}</CoreAlert>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <CoreKpi label={t("kpiAlive")} value={n(alive.length)} />
        <CoreKpi label={t("kpiGreen")} value={n(count("green"))} dot="bg-health-green" />
        <CoreKpi label={t("kpiOrange")} value={n(count("orange"))} dot="bg-health-orange" />
        <CoreKpi label={t("kpiRed")} value={n(count("red"))} dot="bg-health-red" />
        <CoreKpi label={t("kpiDead")} value={n(dead)} dot="bg-health-dead" />
        <CoreKpi label={t("kpiWaterings7d")} value={n(w7?.count ?? 0)} sub={t("kpiLiters7d", { n: formatNumber(w7?.liters ?? 0, lang) })} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <CoreCard title={t("rankingTitle")} hint={t("rankingHint")}>
          {ranking.length === 0 ? (
            <CoreEmpty>{t("rankingEmpty")}</CoreEmpty>
          ) : (
            <ol className="space-y-3">
              {ranking.slice(0, 10).map((r, i) => (
                <li key={r.id}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <Link href={`/admin/trees?school=${r.id}`} className="truncate font-medium text-gray-900 hover:text-emerald-800">
                      <span className="me-2 text-gray-400 tabular-nums">{i + 1}.</span>
                      {r.name}
                    </Link>
                    <span className="shrink-0 tabular-nums text-gray-600">
                      {formatNumber(r.rate * 100, lang)} % <span className="text-xs text-gray-400">({n(r.green)}/{n(r.total)})</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-health-green" style={{ width: `${Math.round(r.rate * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CoreCard>

        <CoreCard
          title={t("redTitle")}
          actions={red.length > 0 && <Link href="/admin/trees?health=red" className="text-sm font-medium text-emerald-700 hover:underline">{t("seeAll")}</Link>}
        >
          {red.length === 0 ? (
            <CoreEmpty>{t("redEmpty")}</CoreEmpty>
          ) : (
            <ul className="divide-y divide-gray-100">
              {red.slice(0, 8).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0">
                    <Link href={`/admin/trees/${r.id}`} className="font-mono font-semibold text-emerald-800 hover:underline" dir="ltr">{r.code}</Link>
                    <span className="ms-2 text-gray-600">{pick(lang, r.speciesFr, r.speciesAr)} · {schoolName.get(r.schoolId)}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-gray-500">
                    {r.lastWateredAt ? formatDate(r.lastWateredAt, lang, true) : t("never")}
                    <HealthBadge health="red" lang={lang} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CoreCard>
      </div>
    </div>
  );
}
