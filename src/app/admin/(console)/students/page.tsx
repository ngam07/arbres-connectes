import Link from "next/link";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { pick } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { studentScope, visibleSchools } from "@/lib/people/server";
import {
  PeopleBadge, PeopleEmpty, PeoplePageHeader, PeoplePager, PeopleTable,
  firstParam, pageParam, peopleBtn, peopleBtnGhost, peopleInputInline, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";

const PER_PAGE = 50;

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await requireStaff("team");
  const { t, lang } = await getT(adminPeople);
  const sp = await searchParams;
  const q = firstParam(sp.q)?.trim();
  const schoolRaw = Number(firstParam(sp.school));
  const school = Number.isInteger(schoolRaw) && schoolRaw > 0 && canAccessSchool(u, schoolRaw) ? schoolRaw : undefined;
  const page = pageParam(sp.page);

  const schools = await visibleSchools(u);
  const like = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
  const where = and(
    studentScope(u),
    school ? eq(schema.students.schoolId, school) : undefined,
    like
      ? or(
          ilike(schema.students.firstName, like),
          ilike(schema.students.lastName, like),
          ilike(schema.students.whatsapp, like.replace(/[\s+]/g, "")),
        )
      : undefined,
  );

  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(schema.students).where(where);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const rows = await db
    .select({
      id: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      className: schema.students.className,
      whatsapp: schema.students.whatsapp,
      active: schema.students.active,
      waFailed: schema.students.whatsappFailedAt,
      schoolFr: schema.schools.nameFr,
      schoolAr: schema.schools.nameAr,
      trees: sql<number>`(select count(*)::int from sponsorships sp where sp.student_id = ${schema.students.id} and sp.starts_at <= now() and (sp.ends_at is null or sp.ends_at > now()))`,
      push: sql<number>`(select count(*)::int from push_subscriptions ps where ps.student_id = ${schema.students.id})`,
    })
    .from(schema.students)
    .innerJoin(schema.schools, eq(schema.schools.id, schema.students.schoolId))
    .where(where)
    .orderBy(asc(schema.students.lastName), asc(schema.students.firstName))
    .limit(PER_PAGE)
    .offset((Math.min(page, pages) - 1) * PER_PAGE);

  return (
    <div className="mx-auto max-w-6xl">
      <PeoplePageHeader title={t("studentsTitle")} intro={t("studentsIntro")}
        actions={<Link href="/admin/students/new" className={peopleBtn}>{t("newStudent")}</Link>} />

      <form className="mb-4 flex flex-wrap items-end gap-2" method="get">
        <select name="school" defaultValue={school ?? ""} className={peopleInputInline} aria-label={t("selectSchool")}>
          <option value="">{t("allSchools")}</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>{pick(lang, s.nameFr, s.nameAr)}</option>
          ))}
        </select>
        <input name="q" defaultValue={q ?? ""} placeholder={t("searchPlaceholder")} className={`${peopleInputInline} w-64 max-w-full`} />
        <button className={peopleBtnGhost}>{t("filter")}</button>
      </form>

      {rows.length === 0 ? (
        <PeopleEmpty>{t("none")}</PeopleEmpty>
      ) : (
        <PeopleTable head={<>
          <th className={peopleTh}>{t("colName")}</th>
          <th className={peopleTh}>{t("className")}</th>
          <th className={peopleTh}>{t("colSchool")}</th>
          <th className={peopleTh}>{t("whatsapp")}</th>
          <th className={peopleTh}>{t("treesCount")}</th>
          <th className={peopleTh}>{t("notifications")}</th>
          <th className={peopleTh}>{t("status")}</th>
        </>}>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-gray-50">
              <td className={peopleTd}>
                <Link href={`/admin/students/${r.id}`} className="font-medium text-emerald-800 hover:underline">
                  {r.firstName} {r.lastName}
                </Link>
              </td>
              <td className={peopleTd}>{r.className ?? "—"}</td>
              <td className={peopleTd}>{pick(lang, r.schoolFr, r.schoolAr)}</td>
              <td className={peopleTd}><span dir="ltr">+{r.whatsapp}</span></td>
              <td className={peopleTd}>{r.trees}</td>
              <td className={peopleTd}>
                <div className="flex flex-wrap gap-1">
                  {r.waFailed && <PeopleBadge tone="red">{t("notifWaFailed")}</PeopleBadge>}
                  {r.push === 0 && <PeopleBadge tone="orange">{t("notifNoPush")}</PeopleBadge>}
                  {!r.waFailed && r.push > 0 && <PeopleBadge tone="green">{t("notifOk")}</PeopleBadge>}
                </div>
              </td>
              <td className={peopleTd}>
                {r.active ? <PeopleBadge tone="green">{t("active")}</PeopleBadge> : <PeopleBadge>{t("inactive")}</PeopleBadge>}
              </td>
            </tr>
          ))}
        </PeopleTable>
      )}
      <PeoplePager page={Math.min(page, pages)} pages={pages} basePath="/admin/students"
        params={{ q, school: school ? String(school) : undefined }}
        labels={{ prev: t("prev"), next: t("next"), pageOf: t("pageOf", { n: Math.min(page, pages), total: pages }) }} />
    </div>
  );
}
