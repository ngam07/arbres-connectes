import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { getSettings } from "@/lib/settings";
import {
  PeopleEmpty, PeoplePageHeader, PeoplePager, PeopleTable, pageParam, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";

const PER_PAGE = 50;

/** Journal des actions (lecture seule). Les données journalisées ne contiennent jamais de code. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff("admin");
  const { t, lang } = await getT(adminPeople);
  const page = pageParam((await searchParams).page);
  const tz = (await getSettings()).timezone;

  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(schema.auditLog);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const cur = Math.min(page, pages);
  const rows = await db
    .select({
      id: schema.auditLog.id,
      actorKind: schema.auditLog.actorKind,
      action: schema.auditLog.action,
      entity: schema.auditLog.entity,
      entityId: schema.auditLog.entityId,
      data: schema.auditLog.data,
      ip: schema.auditLog.ip,
      createdAt: schema.auditLog.createdAt,
      staffName: schema.staffUsers.name,
      sFirst: schema.students.firstName,
      sLast: schema.students.lastName,
    })
    .from(schema.auditLog)
    .leftJoin(schema.staffUsers, and(eq(schema.auditLog.actorKind, "staff"), eq(schema.staffUsers.id, schema.auditLog.actorId)))
    .leftJoin(schema.students, and(eq(schema.auditLog.actorKind, "student"), eq(schema.students.id, schema.auditLog.actorId)))
    .orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id))
    .limit(PER_PAGE)
    .offset((cur - 1) * PER_PAGE);

  return (
    <div className="mx-auto max-w-6xl">
      <PeoplePageHeader title={t("auditTitle")} intro={t("auditHelp")} />
      {rows.length === 0 ? (
        <PeopleEmpty>{t("none")}</PeopleEmpty>
      ) : (
        <PeopleTable head={<>
          <th className={peopleTh}>{t("date")}</th>
          <th className={peopleTh}>{t("actor")}</th>
          <th className={peopleTh}>{t("action")}</th>
          <th className={peopleTh}>{t("entity")}</th>
          <th className={peopleTh}>{t("details")}</th>
          <th className={peopleTh}>{t("ip")}</th>
        </>}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={`${peopleTd} whitespace-nowrap`}>{formatDate(r.createdAt, lang, true, tz)}</td>
              <td className={peopleTd}>
                {r.actorKind === "staff" && r.staffName
                  ? r.staffName
                  : r.actorKind === "student" && r.sFirst
                    ? t("actorStudent", { name: `${r.sFirst} ${r.sLast}` })
                    : t("system")}
              </td>
              <td className={peopleTd}><code className="text-xs" dir="ltr">{r.action}</code></td>
              <td className={peopleTd}><code className="text-xs" dir="ltr">{r.entity}{r.entityId != null ? ` #${r.entityId}` : ""}</code></td>
              <td className={`${peopleTd} max-w-sm`}>
                {r.data ? <code className="block truncate text-xs text-gray-500" dir="ltr" title={JSON.stringify(r.data)}>{JSON.stringify(r.data)}</code> : null}
              </td>
              <td className={peopleTd}><span className="text-xs text-gray-500" dir="ltr">{r.ip ?? ""}</span></td>
            </tr>
          ))}
        </PeopleTable>
      )}
      <PeoplePager page={cur} pages={pages} basePath="/admin/audit" params={{}}
        labels={{ prev: t("prev"), next: t("next"), pageOf: t("pageOf", { n: cur, total: pages }) }} />
    </div>
  );
}
