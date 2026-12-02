import Link from "next/link";
import { and, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate, pick, translator } from "@/lib/i18n/core";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import { common } from "@/lib/i18n/dict/common";
import { getSettings } from "@/lib/settings";
import { getTreeStates } from "@/lib/trees";
import { treeCode } from "@/lib/utils";
import { visibleSchools } from "@/lib/people/server";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import {
  PeopleBadge, PeopleCard, PeopleEmpty, PeoplePageHeader, PeopleTable,
  firstParam, peopleBtnGhost, peopleInputInline, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";
import { resolveAlertAction } from "./actions";

const TYPES = ["watering_due", "watering_late", "watering_critical", "photo_missing", "no_sponsor", "delivery_failed"] as const;
type AlertType = (typeof TYPES)[number];
const TYPE_KEY: Record<AlertType, PeopleKey> = {
  watering_due: "typeWateringDue",
  watering_late: "typeWateringLate",
  watering_critical: "typeWateringCritical",
  photo_missing: "typePhotoMissing",
  no_sponsor: "typeNoSponsor",
  delivery_failed: "typeDeliveryFailed",
};
const TYPE_TONE: Record<AlertType, "orange" | "red" | "gray" | "blue"> = {
  watering_due: "blue",
  watering_late: "orange",
  watering_critical: "red",
  photo_missing: "orange",
  no_sponsor: "red",
  delivery_failed: "red",
};
const HEALTH_TONE = { green: "green", orange: "orange", red: "red", dead: "gray" } as const;

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await requireStaff("team");
  const { t, lang } = await getT(adminPeople);
  const c = translator(common, lang);
  const sp = await searchParams;
  const typeRaw = firstParam(sp.type);
  const type = TYPES.find((x) => x === typeRaw);
  const schoolRaw = Number(firstParam(sp.school));
  const school = Number.isInteger(schoolRaw) && schoolRaw > 0 && canAccessSchool(u, schoolRaw) ? schoolRaw : undefined;
  const isAdmin = u.role !== "team";

  const settings = await getSettings();
  const tz = settings.timezone;
  const schools = await visibleSchools(u);
  const schoolName = new Map(schools.map((s) => [s.id, pick(lang, s.nameFr, s.nameAr)]));

  // Collège de la cible : arbre, sinon collégien
  const targetSchool = sql<number | null>`coalesce(${schema.trees.schoolId}, ${schema.students.schoolId})`;
  const scope: SQL | undefined =
    u.schoolIds === null
      ? undefined
      : or(
          inArray(schema.trees.schoolId, u.schoolIds.length ? u.schoolIds : [-1]),
          inArray(schema.students.schoolId, u.schoolIds.length ? u.schoolIds : [-1]),
        );

  const base = (status: "open" | "resolved") =>
    db
      .select({
        id: schema.alerts.id,
        type: schema.alerts.type,
        treeId: schema.alerts.treeId,
        studentId: schema.alerts.studentId,
        firstName: schema.students.firstName,
        lastName: schema.students.lastName,
        escalation: schema.alerts.escalation,
        openedAt: schema.alerts.openedAt,
        resolvedAt: schema.alerts.resolvedAt,
        schoolId: targetSchool,
      })
      .from(schema.alerts)
      .leftJoin(schema.trees, eq(schema.trees.id, schema.alerts.treeId))
      .leftJoin(schema.students, eq(schema.students.id, schema.alerts.studentId))
      .where(
        and(
          eq(schema.alerts.status, status),
          scope,
          type ? eq(schema.alerts.type, type) : undefined,
          school ? sql`${targetSchool} = ${school}` : undefined,
        ),
      );

  const [open, resolved, unsponsored] = await Promise.all([
    base("open").orderBy(desc(schema.alerts.openedAt)).limit(500),
    base("resolved").orderBy(desc(schema.alerts.resolvedAt)).limit(50),
    getTreeStates(
      and(
        eq(schema.trees.status, "alive"),
        u.schoolIds === null ? undefined : inArray(schema.trees.schoolId, u.schoolIds.length ? u.schoolIds : [-1]),
        school ? eq(schema.trees.schoolId, school) : undefined,
      ),
      settings,
    ).then((all) => all.filter((tr) => tr.sponsorCount === 0)),
  ]);

  const healthLabel = { green: c("healthGreen"), orange: c("healthOrange"), red: c("healthRed"), dead: c("healthDead") };

  const target = (a: (typeof open)[number]) => (
    <div className="flex flex-col gap-0.5">
      {a.treeId && (
        <Link href={`/admin/trees/${a.treeId}`} className="font-mono font-medium text-emerald-800 hover:underline" dir="ltr">
          {treeCode(a.treeId)}
        </Link>
      )}
      {a.studentId && (
        <Link href={`/admin/students/${a.studentId}`} className="text-emerald-800 hover:underline">
          {a.firstName} {a.lastName}
        </Link>
      )}
      {a.schoolId != null && <span className="text-xs text-gray-500">{schoolName.get(a.schoolId)}</span>}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PeoplePageHeader title={t("alertsTitle")} intro={t("alertsIntro")} />

      <form className="flex flex-wrap items-end gap-2" method="get">
        <select name="type" defaultValue={type ?? ""} className={peopleInputInline} aria-label={t("alertType")}>
          <option value="">{t("all")}</option>
          {TYPES.map((x) => (
            <option key={x} value={x}>{t(TYPE_KEY[x])}</option>
          ))}
        </select>
        <select name="school" defaultValue={school ?? ""} className={peopleInputInline} aria-label={c("school")}>
          <option value="">{t("allSchools")}</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>{pick(lang, s.nameFr, s.nameAr)}</option>
          ))}
        </select>
        <button className={peopleBtnGhost}>{t("filter")}</button>
      </form>

      {(!type || type === "no_sponsor") && (
        <PeopleCard title={`${t("unsponsoredTitle")} (${unsponsored.length})`} help={t("unsponsoredHelp")}>
          {unsponsored.length === 0 ? (
            <p className="text-sm text-emerald-700">{t("allSponsored")}</p>
          ) : (
            <ul className="flex flex-wrap gap-2" data-testid="unsponsored-list">
              {unsponsored.map((tr) => (
                <li key={tr.id}>
                  <Link href={`/admin/trees/${tr.id}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-2 py-1 text-sm hover:bg-gray-50">
                    <span className="font-mono" dir="ltr">{tr.code}</span>
                    <span className="text-xs text-gray-500">{schoolName.get(tr.schoolId)}</span>
                    <PeopleBadge tone={HEALTH_TONE[tr.health]}>{healthLabel[tr.health]}</PeopleBadge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PeopleCard>
      )}

      <section>
        <h2 className="mb-2 text-base font-semibold">{t("openAlerts")} ({open.length})</h2>
        {open.length === 0 ? (
          <PeopleEmpty>{t("noOpenAlerts")}</PeopleEmpty>
        ) : (
          <PeopleTable head={<>
            <th className={peopleTh}>{t("alertType")}</th>
            <th className={peopleTh}>{t("target")}</th>
            <th className={peopleTh}>{t("openedAt")}</th>
            <th className={peopleTh}>{t("escalation")}</th>
            {isAdmin && <th className={peopleTh}>{t("actions")}</th>}
          </>}>
            {open.map((a) => (
              <tr key={a.id}>
                <td className={peopleTd}><PeopleBadge tone={TYPE_TONE[a.type]}>{t(TYPE_KEY[a.type])}</PeopleBadge></td>
                <td className={peopleTd}>{target(a)}</td>
                <td className={peopleTd}>{formatDate(a.openedAt, lang, true, tz)}</td>
                <td className={peopleTd}>{t("escalationN", { n: a.escalation })}</td>
                {isAdmin && (
                  <td className={peopleTd}>
                    <PeopleActionForm action={resolveAlertAction} lang={lang} submitLabel={t("markResolved")} submitClassName={peopleBtnGhost}>
                      <input type="hidden" name="alertId" value={a.id} />
                    </PeopleActionForm>
                  </td>
                )}
              </tr>
            ))}
          </PeopleTable>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">{t("resolvedAlerts")}</h2>
        {resolved.length === 0 ? (
          <PeopleEmpty>{t("noResolvedAlerts")}</PeopleEmpty>
        ) : (
          <PeopleTable head={<>
            <th className={peopleTh}>{t("alertType")}</th>
            <th className={peopleTh}>{t("target")}</th>
            <th className={peopleTh}>{t("openedAt")}</th>
            <th className={peopleTh}>{t("resolvedAt")}</th>
          </>}>
            {resolved.map((a) => (
              <tr key={a.id} className="text-gray-600">
                <td className={peopleTd}><PeopleBadge>{t(TYPE_KEY[a.type])}</PeopleBadge></td>
                <td className={peopleTd}>{target(a)}</td>
                <td className={peopleTd}>{formatDate(a.openedAt, lang, true, tz)}</td>
                <td className={peopleTd}>{a.resolvedAt ? formatDate(a.resolvedAt, lang, true, tz) : "—"}</td>
              </tr>
            ))}
          </PeopleTable>
        )}
      </section>
    </div>
  );
}
