import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import { translator } from "@/lib/i18n/core";
import { alertsDict } from "@/lib/i18n/dict/alerts";
import type { AdminRecipient, AlertDeps, Courier, TreeCtx } from "./engine";
import { adminAlertsLink, appUrl } from "./messages";
import { alreadyReserved, finish, reserve } from "./store";
import { isQuietHour, isoWeekKey, localParts } from "./time";

/**
 * Résumé hebdomadaire : une fois par semaine ISO, le lundi hors heures calmes
 * (rattrapage possible le mardi si le serveur était arrêté le lundi),
 * e-mail détaillé à settings.weeklySummaryEmails + WhatsApp court aux admins.
 * Dédoublonné par la table `deliveries` (clé `weekly:<AAAA-Www>:<destinataire>`) :
 * un envoi reporté (SMTP absent, WAHA injoignable) repart au passage suivant.
 */
export type WeeklyReport = { week: string; sent: number; failed: number; postponed: number };

type SchoolName = { id: number; nameFr: string; nameAr: string };

const tFr = translator(alertsDict, "fr");
const tAr = translator(alertsDict, "ar");

/** Nombre de collèges « les moins actifs » listés. */
const LEAST_ACTIVE = 3;

export async function runWeekly(ctx: {
  now: Date;
  settings: AppSettings;
  trees: TreeCtx[];
  admins: AdminRecipient[];
  courier: Courier;
  deps: AlertDeps;
  schools: Map<number, SchoolName>;
}): Promise<WeeklyReport | null> {
  const { now, settings: s, deps } = ctx;
  const weekday = localParts(now, s.timezone).weekday; // 1 = lundi
  if (weekday > 2 || isQuietHour(now, s)) return null;
  const week = isoWeekKey(now, s.timezone);

  const emails = [...new Set((s.weeklySummaryEmails ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  const emailTodo: string[] = [];
  for (const e of emails) if (!(await alreadyReserved(`weekly:${week}:email:${e}`, "email"))) emailTodo.push(e);
  const waTodo: AdminRecipient[] = [];
  for (const a of ctx.admins) if (!(await alreadyReserved(`weekly:${week}:wa:${a.number}`, "whatsapp"))) waTodo.push(a);
  if (!emailTodo.length && !waTodo.length) return null; // déjà fait cette semaine (ou personne à prévenir)

  const report: WeeklyReport = { week, sent: 0, failed: 0, postponed: 0 };
  const data = await collect(ctx);

  // ─── E-mail détaillé (français puis arabe) ───
  const vars = { week };
  const section = (t: typeof tFr) =>
    [
      t("weeklyTitle", vars),
      "",
      t("weeklyRed", { n: data.red }),
      t("weeklyOrange", { n: data.orange }),
      t("weeklyPhotos", { n: data.photos }),
      t("weeklyNoSponsor", { n: data.noSponsor }),
      t("weeklyFailures", { n: data.failures, students: data.failingStudents }),
      "",
      t("weeklyLeastActive"),
      ...(data.leastActive.length
        ? data.leastActive.map((x) =>
            t("weeklySchoolLine", {
              school: t === tAr ? x.nameAr || x.nameFr : x.nameFr || x.nameAr,
              ratio: x.ratio.toFixed(1),
              trees: x.trees,
            }),
          )
        : [t("weeklyNone")]),
    ].join("\n");
  const text = `${section(tFr)}\n\n${adminAlertsLink()}\n\n──────────\n\n${section(tAr)}\n\n${appUrl()}/admin`;
  const subject = `${tFr("weeklySubject", vars)} / ${tAr("weeklySubject", vars)}`;

  for (const to of emailTodo) {
    if (!deps.emailEnabled) {
      report.postponed++;
      deps.log({ level: "warn", event: "weekly_postponed", channel: "email", reason: "email_not_configured" });
      continue;
    }
    const id = await reserve({ alertId: null, channel: "email", recipient: to, dedupKey: `weekly:${week}:email:${to}`, now });
    if (!id) continue;
    let r;
    try {
      r = await deps.sendEmail(to, subject, text);
    } catch (e) {
      r = { ok: false as const, error: `exception:${String((e as Error)?.message ?? e).slice(0, 150)}` };
    }
    await finish([id], r);
    if (r.ok) report.sent++;
    else {
      report.failed++;
      deps.log({ level: "warn", event: "weekly_email_failed", error: r.error });
    }
  }

  // ─── WhatsApp court aux admins ───
  const short = (t: typeof tFr) =>
    t("weeklyShort", {
      week,
      red: data.red,
      orange: data.orange,
      photos: data.photos,
      noSponsor: data.noSponsor,
      failures: data.failures,
    });
  const waText = `${short(tFr)}\n\n${short(tAr)}\n\n${adminAlertsLink()}`;
  for (const a of waTodo) {
    const blocked = ctx.courier.blocked();
    if (blocked) {
      report.postponed++;
      deps.log({ level: "info", event: "weekly_postponed", channel: "whatsapp", reason: blocked });
      continue;
    }
    const id = await reserve({
      alertId: null,
      channel: "whatsapp",
      staffId: a.staffId,
      recipient: a.number,
      dedupKey: `weekly:${week}:wa:${a.number}`,
      now,
    });
    if (!id) continue;
    const r = await ctx.courier.whatsapp([id], a.number, waText, null);
    if (r === "sent") report.sent++;
    else if (r === "failed") report.failed++;
    else report.postponed++;
  }

  deps.log({ level: "info", event: "weekly_done", ...report });
  return report;
}

/** Chiffres du résumé. */
async function collect(ctx: { now: Date; settings: AppSettings; trees: TreeCtx[]; schools: Map<number, SchoolName> }) {
  const { now, settings: s, trees } = ctx;
  const since = new Date(now.getTime() - 7 * 86_400_000);

  const red = trees.filter((t) => t.h === "red").length;
  const orange = trees.filter((t) => t.h === "orange").length;

  const openCounts = await db
    .select({ type: schema.alerts.type, n: sql<number>`count(*)::int` })
    .from(schema.alerts)
    .where(eq(schema.alerts.status, "open"))
    .groupBy(schema.alerts.type);
  const countOf = (type: string) => openCounts.find((c) => c.type === type)?.n ?? 0;

  const [fail] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.deliveries)
    .where(and(eq(schema.deliveries.status, "failed"), gte(schema.deliveries.createdAt, since)));
  const [failingStudents] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.students)
    .where(and(eq(schema.students.active, true), gte(schema.students.whatsappFailCount, Math.max(1, s.deliveryFailThreshold))));

  // Collèges les moins actifs : arrosages des 7 derniers jours / arbres vivants
  const wateringRows = await db
    .select({ schoolId: schema.trees.schoolId, n: sql<number>`count(*)::int` })
    .from(schema.waterings)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.waterings.treeId))
    .where(and(gte(schema.waterings.wateredAt, since), lte(schema.waterings.wateredAt, now)))
    .groupBy(schema.trees.schoolId);
  const treesBySchool = new Map<number, number>();
  for (const t of trees) treesBySchool.set(t.schoolId, (treesBySchool.get(t.schoolId) ?? 0) + 1);
  const leastActive = [...treesBySchool.entries()]
    .map(([schoolId, n]) => {
      const w = wateringRows.find((r) => r.schoolId === schoolId)?.n ?? 0;
      const sc = ctx.schools.get(schoolId);
      return { schoolId, nameFr: sc?.nameFr ?? `#${schoolId}`, nameAr: sc?.nameAr ?? "", trees: n, ratio: w / n };
    })
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, LEAST_ACTIVE);

  return {
    red,
    orange,
    photos: countOf("photo_missing"),
    noSponsor: countOf("no_sponsor"),
    failures: fail?.n ?? 0,
    failingStudents: failingStudents?.n ?? 0,
    leastActive,
  };
}
