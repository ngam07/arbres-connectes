import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate, translator, type Lang } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { auditLabels } from "@/lib/i18n/dict/audit";
import { getSettings } from "@/lib/settings";
import {
  PeopleEmpty, PeoplePageHeader, PeoplePager, PeopleTable, pageParam, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";

const PER_PAGE = 50;

/** Traduit un code du journal s'il est connu, sinon le renvoie tel quel. */
function label(lang: Lang, prefix: "a_" | "e_", code: string): string {
  const key = `${prefix}${code}`;
  return key in auditLabels.fr ? translator(auditLabels, lang)(key as keyof typeof auditLabels.fr) : code;
}

/** Valeur lisible d'un détail : {from,to} → « a → b », booléens, listes. */
function value(lang: Lang, v: unknown): string {
  const l = translator(auditLabels, lang);
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? l("yes") : l("no");
  if (Array.isArray(v)) return v.map((x) => value(lang, x)).join(", ") || "—";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("from" in o && "to" in o) return `${value(lang, o.from)} → ${value(lang, o.to)}`;
    return JSON.stringify(o);
  }
  return String(v);
}

/** Détails sous forme « libellé : valeur » (libellés des paramètres et des champs connus traduits). */
function details(lang: Lang, data: unknown): { k: string; v: string }[] {
  if (!data || typeof data !== "object") return [];
  const p = translator(adminPeople, lang);
  return Object.entries(data as Record<string, unknown>).map(([k, v]) => ({
    k: k in adminPeople.fr ? p(k as keyof typeof adminPeople.fr) : k,
    v: value(lang, v),
  }));
}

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
                    : r.action === "login_failed" || r.action === "login_locked"
                      ? translator(auditLabels, lang)("anonymous")
                      : t("system")}
              </td>
              <td className={peopleTd}>{label(lang, "a_", r.action)}</td>
              <td className={peopleTd}>
                {label(lang, "e_", r.entity)}
                {r.entityId != null && <span className="text-gray-500" dir="ltr"> #{r.entityId}</span>}
              </td>
              <td className={`${peopleTd} max-w-sm`}>
                {details(lang, r.data).map((d) => (
                  <p key={d.k} className="truncate text-xs text-gray-600" title={`${d.k} : ${d.v}`}>
                    <span className="font-medium">{d.k}</span> : <bdi>{d.v}</bdi>
                  </p>
                ))}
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
