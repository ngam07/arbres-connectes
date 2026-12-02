import Link from "next/link";
import { and, asc, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate, pick } from "@/lib/i18n/core";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import { getSettings } from "@/lib/settings";
import {
  PeopleBadge, PeopleCard, PeopleEmpty, PeoplePageHeader, PeoplePager, PeopleTable,
  firstParam, pageParam, peopleBtnGhost, peopleInputInline, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";

const PER_PAGE = 50;
const CHANNELS = ["whatsapp", "push", "email"] as const;
const STATUSES = ["sent", "failed", "skipped"] as const;
const CHANNEL_KEY: Record<(typeof CHANNELS)[number], PeopleKey> = {
  whatsapp: "channelWhatsapp",
  push: "channelPush",
  email: "channelEmail",
};
const STATUS_KEY: Record<(typeof STATUSES)[number], PeopleKey> = { sent: "statusSent", failed: "statusFailed", skipped: "statusSkipped" };
const STATUS_TONE = { sent: "green", failed: "red", skipped: "gray" } as const;

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff("admin");
  const { t, lang } = await getT(adminPeople);
  const sp = await searchParams;
  const channel = CHANNELS.find((x) => x === firstParam(sp.channel));
  const status = STATUSES.find((x) => x === firstParam(sp.status));
  const page = pageParam(sp.page);
  const tz = (await getSettings()).timezone;

  // Parrains actifs qui ne reçoivent pas les notifications
  const noPush = sql<boolean>`not exists (select 1 from push_subscriptions ps where ps.student_id = ${schema.students.id})`;
  const unreachable = await db
    .select({
      id: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      waFailedAt: schema.students.whatsappFailedAt,
      waFailCount: schema.students.whatsappFailCount,
      noPush,
      schoolFr: schema.schools.nameFr,
      schoolAr: schema.schools.nameAr,
    })
    .from(schema.students)
    .innerJoin(schema.schools, eq(schema.schools.id, schema.students.schoolId))
    .where(and(eq(schema.students.active, true), or(isNotNull(schema.students.whatsappFailedAt), noPush)))
    .orderBy(desc(schema.students.whatsappFailedAt), asc(schema.students.lastName))
    .limit(500);

  const where = and(channel ? eq(schema.deliveries.channel, channel) : undefined, status ? eq(schema.deliveries.status, status) : undefined);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(schema.deliveries).where(where);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const cur = Math.min(page, pages);
  const rows = await db
    .select({
      id: schema.deliveries.id,
      channel: schema.deliveries.channel,
      recipient: schema.deliveries.recipient,
      status: schema.deliveries.status,
      error: schema.deliveries.error,
      createdAt: schema.deliveries.createdAt,
      studentId: schema.deliveries.studentId,
      sFirst: schema.students.firstName,
      sLast: schema.students.lastName,
      staffName: schema.staffUsers.name,
    })
    .from(schema.deliveries)
    .leftJoin(schema.students, eq(schema.students.id, schema.deliveries.studentId))
    .leftJoin(schema.staffUsers, eq(schema.staffUsers.id, schema.deliveries.staffId))
    .where(where)
    .orderBy(desc(schema.deliveries.createdAt))
    .limit(PER_PAGE)
    .offset((cur - 1) * PER_PAGE);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PeoplePageHeader title={t("deliveriesTitle")} />

      <PeopleCard title={`${t("unreachableTitle")} (${unreachable.length})`} help={t("unreachableHelp")}>
        {unreachable.length === 0 ? (
          <p className="text-sm text-emerald-700">{t("allReachable")}</p>
        ) : (
          <ul className="divide-y divide-gray-100" data-testid="unreachable-list">
            {unreachable.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <Link href={`/admin/students/${s.id}`} className="font-medium text-emerald-800 hover:underline">
                  {s.firstName} {s.lastName}
                </Link>
                <span className="text-gray-500">{pick(lang, s.schoolFr, s.schoolAr)}</span>
                {s.waFailedAt && (
                  <PeopleBadge tone="red">
                    {t("waFailedSince", { date: formatDate(s.waFailedAt, lang, true, tz), n: s.waFailCount })}
                  </PeopleBadge>
                )}
                {s.noPush && <PeopleBadge tone="orange">{t("notifNoPush")}</PeopleBadge>}
              </li>
            ))}
          </ul>
        )}
      </PeopleCard>

      <section>
        <h2 className="mb-2 text-base font-semibold">{t("journalTitle")}</h2>
        <form className="mb-3 flex flex-wrap items-end gap-2" method="get">
          <select name="channel" defaultValue={channel ?? ""} className={peopleInputInline} aria-label={t("channel")}>
            <option value="">{t("all")}</option>
            {CHANNELS.map((x) => <option key={x} value={x}>{t(CHANNEL_KEY[x])}</option>)}
          </select>
          <select name="status" defaultValue={status ?? ""} className={peopleInputInline} aria-label={t("status")}>
            <option value="">{t("all")}</option>
            {STATUSES.map((x) => <option key={x} value={x}>{t(STATUS_KEY[x])}</option>)}
          </select>
          <button className={peopleBtnGhost}>{t("filter")}</button>
        </form>
        {rows.length === 0 ? (
          <PeopleEmpty>{t("noDeliveries")}</PeopleEmpty>
        ) : (
          <PeopleTable head={<>
            <th className={peopleTh}>{t("date")}</th>
            <th className={peopleTh}>{t("channel")}</th>
            <th className={peopleTh}>{t("recipient")}</th>
            <th className={peopleTh}>{t("status")}</th>
            <th className={peopleTh}>{t("errorCol")}</th>
          </>}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${peopleTd} whitespace-nowrap`}>{formatDate(r.createdAt, lang, true, tz)}</td>
                <td className={peopleTd}>{t(CHANNEL_KEY[r.channel])}</td>
                <td className={peopleTd}>
                  {r.studentId ? (
                    <Link href={`/admin/students/${r.studentId}`} className="text-emerald-800 hover:underline">{r.sFirst} {r.sLast}</Link>
                  ) : r.staffName ? (
                    <span>{t("teamMember", { name: r.staffName })}</span>
                  ) : null}
                  <span className="block max-w-xs truncate text-xs text-gray-500" dir="ltr">{r.recipient}</span>
                </td>
                <td className={peopleTd}><PeopleBadge tone={STATUS_TONE[r.status]}>{t(STATUS_KEY[r.status])}</PeopleBadge></td>
                <td className={`${peopleTd} max-w-xs break-words text-xs text-red-700`}>{r.error ?? ""}</td>
              </tr>
            ))}
          </PeopleTable>
        )}
        <PeoplePager page={cur} pages={pages} basePath="/admin/deliveries" params={{ channel, status }}
          labels={{ prev: t("prev"), next: t("next"), pageOf: t("pageOf", { n: cur, total: pages }) }} />
      </section>
    </div>
  );
}
