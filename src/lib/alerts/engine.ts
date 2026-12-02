import "server-only";
import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db, pool, schema } from "@/db";
import { getSettings } from "@/lib/settings";
import { getTreeStates, type TreeState } from "@/lib/trees";
import { health, isDue, lateHours, localDay, localMonthKey, type TreeHealth } from "@/lib/domain/watering";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import type { Lang } from "@/lib/i18n/core";
import { normalizeWhatsapp, publicName } from "@/lib/utils";
import { sendWhatsapp, isTransportError, type SendResult } from "./channels/whatsapp";
import { sendPushToStudent, studentsWithPush, type PushPayload } from "./channels/push";
import { sendEmail } from "./channels/email";
import * as msg from "./messages";
import { alreadyReserved, finish, releaseForRetry, reserve, whatsappCountSince } from "./store";
import { isQuietHour, localMidnight } from "./time";
import { runWeekly, type WeeklyReport } from "./weekly";

/**
 * MOTEUR D'ALERTES — appelé toutes les 10 minutes (cron → POST /api/cron/alerts,
 * ou `npm run alerts:run`).
 *
 * Garanties :
 * - IDEMPOTENT : relancer le moteur ne crée ni alerte ni message en double.
 *   · une alerte ouverte par (type, dedupKey) — index unique partiel `alerts_open_uq` ;
 *   · chaque envoi est RÉSERVÉ dans `deliveries` (clé unique) AVANT l'appel réseau ;
 *   · un verrou consultatif PostgreSQL empêche deux exécutions simultanées.
 * - SANS SILENCE : chaque échec est journalisé (`deliveries` en échec + erreur) ; l'alerte
 *   reste ouverte ; un envoi reporté (heures calmes, plafond quotidien, WAHA injoignable)
 *   n'est PAS réservé et sera retenté à l'exécution suivante.
 */

// ─── Types publics ───────────────────────────────────────────────────────────

export type AlertDeps = {
  sendWhatsapp: (to: string, text: string) => Promise<SendResult>;
  sendPush: (studentId: number, payload: PushPayload) => Promise<SendResult>;
  sendEmail: (to: string, subject: string, text: string) => Promise<SendResult>;
  sleep: (ms: number) => Promise<void>;
  log: (entry: Record<string, unknown>) => void;
  /** Pause entre deux messages WhatsApp (limite le risque de blocage du numéro) */
  whatsappPauseMs: number;
  /** Canaux disponibles (par défaut : selon les variables d'environnement) */
  whatsappEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  /** Verrou consultatif (désactivé seulement dans un test qui vérifie les réservations) */
  useLock: boolean;
};

export type AlertReport = {
  ok: boolean;
  skipped?: "locked";
  at: string;
  opened: number;
  resolved: number;
  sent: number;
  failed: number;
  postponed: number;
  weekly: WeeklyReport | null;
  errors: string[];
  durationMs: number;
};

type AlertType = (typeof schema.alertType.enumValues)[number];
type AlertRow = typeof schema.alerts.$inferSelect;

type Sponsor = {
  id: number;
  firstName: string;
  lastName: string;
  whatsapp: string;
  lang: Lang;
  schoolId: number;
};

export type AdminRecipient = { number: string; staffId: number | null };

type TreeCtx = TreeState & { h: TreeHealth; due: boolean; late: number };

/** Clé du verrou consultatif PostgreSQL (valeur arbitraire, propre à ce moteur). */
const LOCK_KEY = 72_430_010;

const WATERING_TYPES = ["watering_due", "watering_late", "watering_critical"] as const;

/** Arbres plantés depuis moins de 20 jours : pas de photo pour leur premier mois. */
const PHOTO_GRACE_DAYS = 20;

// ─── Dépendances par défaut ──────────────────────────────────────────────────

function defaultDeps(partial: Partial<AlertDeps>): AlertDeps {
  return {
    sendWhatsapp: partial.sendWhatsapp ?? sendWhatsapp,
    sendPush: partial.sendPush ?? sendPushToStudent,
    sendEmail: partial.sendEmail ?? ((to, subject, text) => sendEmail(to, subject, text)),
    sleep: partial.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    log: partial.log ?? ((entry) => console.log(JSON.stringify({ src: "alerts", ...entry }))),
    whatsappPauseMs: partial.whatsappPauseMs ?? 1000,
    whatsappEnabled: partial.whatsappEnabled ?? (Boolean(partial.sendWhatsapp) || Boolean(process.env.WAHA_URL?.trim())),
    pushEnabled:
      partial.pushEnabled ??
      (Boolean(partial.sendPush) || Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim())),
    emailEnabled: partial.emailEnabled ?? (Boolean(partial.sendEmail) || Boolean(process.env.SMTP_HOST?.trim())),
    useLock: partial.useLock ?? true,
  };
}

/** Masque un numéro dans les journaux (vie privée) : 22244001234 → •••1234 */
const mask = (n: string) => `•••${n.slice(-4)}`;

// ─── Envoi WhatsApp : pause, coupe-circuit, journal ──────────────────────────

/**
 * Point de passage unique de tous les WhatsApp d'une exécution.
 * - pause entre deux messages ;
 * - coupe-circuit : si WAHA est injoignable, les envois suivants de l'exécution sont
 *   reportés (pas des centaines d'échecs identiques) ;
 * - compteur d'échecs consécutifs par collégien.
 */
export class Courier {
  private count = 0;
  circuit: string | null = null;

  constructor(
    private readonly deps: AlertDeps,
    private readonly report: Pick<AlertReport, "sent" | "failed" | "postponed">,
    private readonly now: Date,
  ) {}

  /** Raison d'un report si WhatsApp est indisponible pour cette exécution, sinon null. */
  blocked(): string | null {
    if (!this.deps.whatsappEnabled) return "whatsapp_not_configured";
    return this.circuit;
  }

  /**
   * Envoie un message dont les lignes `ids` de `deliveries` ont été réservées.
   * Retourne "sent", "failed" (définitif, journalisé) ou "retry" (WAHA injoignable).
   */
  async whatsapp(ids: number[], to: string, text: string, studentId: number | null): Promise<"sent" | "failed" | "retry"> {
    if (this.count++ > 0 && this.deps.whatsappPauseMs > 0) await this.deps.sleep(this.deps.whatsappPauseMs);
    let res: SendResult;
    try {
      res = await this.deps.sendWhatsapp(to, text);
    } catch (e) {
      res = { ok: false, error: `exception:${String((e as Error)?.message ?? e).slice(0, 150)}` };
    }

    if (res.ok) {
      await finish(ids, res);
      this.report.sent += ids.length;
      if (studentId) {
        // Premier succès : le compteur d'échecs consécutifs repart de zéro
        await db
          .update(schema.students)
          .set({ whatsappFailCount: 0, whatsappFailedAt: null })
          .where(and(eq(schema.students.id, studentId), gt(schema.students.whatsappFailCount, 0)));
      }
      return "sent";
    }

    this.report.failed += ids.length;
    this.deps.log({ level: "warn", event: "whatsapp_failed", to: mask(to), error: res.error, deliveries: ids });

    if (isTransportError(res.error)) {
      // Le message n'est pas parti : on garde la trace et on retentera plus tard
      await releaseForRetry(ids, res.error, this.now);
      this.circuit = "whatsapp_unreachable";
      return "retry";
    }

    await finish(ids, res);
    // Seule une erreur renvoyée par WAHA pour CE numéro compte contre le collégien
    // (un délai dépassé ou une panne générale ne sont pas de sa faute).
    if (studentId && (res.error.startsWith("http_") || res.error === "invalid_number")) {
      await db
        .update(schema.students)
        .set({ whatsappFailCount: sql`${schema.students.whatsappFailCount} + 1`, whatsappFailedAt: this.now })
        .where(eq(schema.students.id, studentId));
    }
    return "failed";
  }
}

// ─── Moteur ──────────────────────────────────────────────────────────────────

export async function runAlerts(now: Date = new Date(), partialDeps: Partial<AlertDeps> = {}): Promise<AlertReport> {
  const deps = defaultDeps(partialDeps);
  const started = Date.now();
  const report: AlertReport = {
    ok: true,
    at: now.toISOString(),
    opened: 0,
    resolved: 0,
    sent: 0,
    failed: 0,
    postponed: 0,
    weekly: null,
    errors: [],
    durationMs: 0,
  };

  // Une seule exécution à la fois : le verrou est lié à la connexion qui le pose.
  const client = deps.useLock ? await pool.connect() : null;
  try {
    if (client) {
      const r = await client.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [LOCK_KEY]);
      if (!r.rows[0]?.ok) {
        report.skipped = "locked";
        report.durationMs = Date.now() - started;
        deps.log({ level: "info", event: "run_skipped", reason: "locked" });
        return report;
      }
    }
    await execute(now, deps, report);
  } catch (e) {
    report.ok = false;
    report.errors.push(String((e as Error)?.stack ?? e));
  } finally {
    if (client) {
      await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => undefined);
      client.release();
    }
  }
  report.durationMs = Date.now() - started;
  deps.log({ level: report.ok ? "info" : "error", event: "run_done", ...report });
  return report;
}

async function execute(now: Date, deps: AlertDeps, report: AlertReport) {
  const s = await getSettings();
  const tz = s.timezone;
  const monthKey = localMonthKey(now, tz);
  const midnight = localMidnight(now, tz);
  const quiet = isQuietHour(now, s);
  const courier = new Courier(deps, report, now);

  /** Exécute une étape ; une erreur est remontée sans empêcher les étapes suivantes. */
  async function phase(name: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      report.ok = false;
      report.errors.push(`${name}: ${String((e as Error)?.message ?? e)}`);
      deps.log({ level: "error", event: "phase_failed", phase: name, error: String((e as Error)?.stack ?? e) });
    }
  }

  // ─── 1. Chargement ───
  const states = await getTreeStates(undefined, s);
  const trees = new Map<number, TreeCtx>();
  for (const t of states) {
    if (t.status !== "alive") continue;
    // Règles pures de domain/watering.ts, évaluées à l'instant `now` de l'exécution
    trees.set(t.id, { ...t, h: health(t, now, s), due: isDue(t, now, s), late: lateHours(t, now, s) });
  }

  const schoolRows = await db
    .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr })
    .from(schema.schools);
  const schools = new Map(schoolRows.map((r) => [r.id, r]));
  const schoolOf = (id: number) => schools.get(id) ?? { id, nameFr: "", nameAr: "" };

  // Parrains ACTIFS à l'instant `now` (permanents + temporaires en cours), comptes actifs
  const sponsorRows = await db
    .select({
      treeId: schema.sponsorships.treeId,
      id: schema.students.id,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      whatsapp: schema.students.whatsapp,
      lang: schema.students.lang,
      schoolId: schema.students.schoolId,
    })
    .from(schema.sponsorships)
    .innerJoin(schema.students, eq(schema.students.id, schema.sponsorships.studentId))
    .where(
      and(
        lte(schema.sponsorships.startsAt, now),
        or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, now)),
        eq(schema.students.active, true),
      ),
    );
  const sponsors = new Map<number, Sponsor[]>();
  for (const r of sponsorRows) {
    const list = sponsors.get(r.treeId) ?? [];
    if (!list.some((x) => x.id === r.id)) list.push(r);
    sponsors.set(r.treeId, list);
  }
  const allSponsorIds = [...new Set(sponsorRows.map((r) => r.id))];
  const pushSet = deps.pushEnabled ? await studentsWithPush(allSponsorIds) : new Set<number>();

  const photoRows = await db
    .select({ treeId: schema.monthlyPhotos.treeId })
    .from(schema.monthlyPhotos)
    .where(eq(schema.monthlyPhotos.month, monthKey));
  const photos = new Set(photoRows.map((r) => r.treeId));

  // Destinataires admin : admins actifs + numéros des paramètres + équipe du collège
  const staffRows = await db
    .select({ id: schema.staffUsers.id, role: schema.staffUsers.role, whatsapp: schema.staffUsers.whatsapp })
    .from(schema.staffUsers)
    .where(and(eq(schema.staffUsers.active, true), isNotNull(schema.staffUsers.whatsapp)));
  const links = await db.select().from(schema.staffSchools);
  const globalAdmins: AdminRecipient[] = [];
  const teamBySchool = new Map<number, AdminRecipient[]>();
  for (const st of staffRows) {
    const number = normalizeWhatsapp(st.whatsapp ?? "");
    if (!number) continue;
    if (st.role === "admin" || st.role === "super_admin") globalAdmins.push({ number, staffId: st.id });
    else {
      for (const l of links.filter((x) => x.staffId === st.id)) {
        const list = teamBySchool.get(l.schoolId) ?? [];
        list.push({ number, staffId: st.id });
        teamBySchool.set(l.schoolId, list);
      }
    }
  }
  for (const raw of s.adminWhatsapps ?? []) {
    const number = normalizeWhatsapp(String(raw));
    if (number) globalAdmins.push({ number, staffId: null });
  }
  const dedupRecipients = (list: AdminRecipient[]) => {
    const seen = new Map<string, AdminRecipient>();
    for (const r of list) if (!seen.has(r.number) || (r.staffId && !seen.get(r.number)!.staffId)) seen.set(r.number, r);
    return [...seen.values()];
  };
  const admins = dedupRecipients(globalAdmins);
  const adminsFor = (schoolId: number | null) =>
    dedupRecipients([...admins, ...(schoolId ? (teamBySchool.get(schoolId) ?? []) : [])]);

  const openRows = await db.select().from(schema.alerts).where(eq(schema.alerts.status, "open"));
  const open = new Map<string, AlertRow>(openRows.map((a) => [`${a.type}|${a.dedupKey}`, a]));

  // ─── Ouverture / résolution ───

  async function ensureOpen(
    type: AlertType,
    dedupKey: string,
    target: { treeId?: number; studentId?: number },
    details: Record<string, unknown>,
  ): Promise<AlertRow> {
    const k = `${type}|${dedupKey}`;
    const known = open.get(k);
    if (known) return known;
    const inserted = await db
      .insert(schema.alerts)
      .values({
        type,
        dedupKey,
        treeId: target.treeId ?? null,
        studentId: target.studentId ?? null,
        status: "open",
        openedAt: now,
        details,
      })
      .onConflictDoNothing({
        target: [schema.alerts.type, schema.alerts.dedupKey],
        where: sql`status = 'open'`,
      })
      .returning();
    let row = inserted[0];
    if (row) {
      report.opened++;
      deps.log({ level: "info", event: "alert_opened", type, dedupKey, id: row.id });
    } else {
      // Ouverte entre-temps par une autre exécution
      [row] = await db
        .select()
        .from(schema.alerts)
        .where(and(eq(schema.alerts.type, type), eq(schema.alerts.dedupKey, dedupKey), eq(schema.alerts.status, "open")));
    }
    open.set(k, row);
    return row;
  }

  const toResolve = new Map<number, { row: AlertRow; reason: string }>();
  const markResolved = (row: AlertRow, reason: string) => toResolve.set(row.id, { row, reason });

  async function flushResolutions() {
    const byReason = new Map<string, AlertRow[]>();
    for (const { row, reason } of toResolve.values()) byReason.set(reason, [...(byReason.get(reason) ?? []), row]);
    for (const [reason, rows] of byReason) {
      const done = await db
        .update(schema.alerts)
        .set({
          status: "resolved",
          resolvedAt: now,
          details: sql`coalesce(${schema.alerts.details}, '{}'::jsonb) || ${JSON.stringify({ resolution: reason })}::jsonb`,
        })
        .where(and(inArray(schema.alerts.id, rows.map((r) => r.id)), eq(schema.alerts.status, "open")))
        .returning({ id: schema.alerts.id });
      report.resolved += done.length;
      for (const r of rows) open.delete(`${r.type}|${r.dedupKey}`);
      if (done.length) deps.log({ level: "info", event: "alerts_resolved", reason, ids: done.map((d) => d.id) });
    }
    toResolve.clear();
  }

  await phase("rules", async () => {
    const byTree = new Map<number, AlertRow[]>();
    for (const a of open.values()) if (a.treeId) byTree.set(a.treeId, [...(byTree.get(a.treeId) ?? []), a]);

    // h. Arbre mort ou remplacé : toutes ses alertes ouvertes sont résolues
    for (const [treeId, list] of byTree) if (!trees.has(treeId)) for (const a of list) markResolved(a, "tree_not_alive");

    const day = localDay(now, tz);
    for (const t of trees.values()) {
      const existing = byTree.get(t.id) ?? [];
      const code = t.code;

      // a–d. Arrosage : une clé par échéance ; un arrosage change l'échéance → résolution
      const key = `tree:${t.id}:${t.nextDueAt.toISOString()}`;
      const wanted: Record<(typeof WATERING_TYPES)[number], boolean> = {
        watering_due: t.due,
        watering_late: t.h === "orange" || t.h === "red",
        watering_critical: t.h === "red",
      };
      for (const type of WATERING_TYPES) {
        for (const a of existing) {
          if (a.type !== type) continue;
          if (a.dedupKey !== key) markResolved(a, "watered");
          else if (!wanted[type]) markResolved(a, "condition_cleared");
        }
        if (wanted[type]) {
          await ensureOpen(type, key, { treeId: t.id }, { code, nextDueAt: t.nextDueAt.toISOString(), health: t.h });
        }
      }

      // e. Photo du mois
      const photoKey = `tree:${t.id}:${monthKey}`;
      // Âge de l'arbre au jour du rappel de ce mois (approximation au jour près)
      const ageAtReminderDays =
        (now.getTime() - t.plantedAt.getTime()) / 86_400_000 - Math.max(0, day - s.photoReminderDay);
      const photoWanted = day >= s.photoReminderDay && !photos.has(t.id) && ageAtReminderDays >= PHOTO_GRACE_DAYS;
      for (const a of existing) {
        if (a.type !== "photo_missing") continue;
        if (a.dedupKey !== photoKey) markResolved(a, "month_over");
        else if (!photoWanted) markResolved(a, photos.has(t.id) ? "photo_received" : "condition_cleared");
      }
      if (photoWanted) await ensureOpen("photo_missing", photoKey, { treeId: t.id }, { code, month: monthKey });

      // f. Arbre sans parrain (console + résumé hebdomadaire, pas de WhatsApp)
      const hasSponsor = (sponsors.get(t.id) ?? []).length > 0;
      for (const a of existing) if (a.type === "no_sponsor" && hasSponsor) markResolved(a, "sponsor_assigned");
      if (!hasSponsor) await ensureOpen("no_sponsor", `tree:${t.id}`, { treeId: t.id }, { code });
    }
    await flushResolutions();
  });

  // ─── 2. Notifications ───

  /** Suivi des étapes : une étape est « terminée » si aucun envoi n'a été reporté. */
  const steps = new Map<number, { alert: AlertRow; planned: Set<number>; incomplete: Set<number>; sent: boolean }>();
  const plan = (alert: AlertRow, step: number) => {
    const e = steps.get(alert.id) ?? { alert, planned: new Set(), incomplete: new Set(), sent: false };
    e.planned.add(step);
    steps.set(alert.id, e);
    return e;
  };
  const postpone = (alert: AlertRow, step: number, reason: string, extra: Record<string, unknown> = {}) => {
    plan(alert, step).incomplete.add(step);
    report.postponed++;
    deps.log({ level: "info", event: "delivery_postponed", alertId: alert.id, step, reason, ...extra });
  };

  /** Prévient un parrain (WhatsApp + push), étape `step` d'une alerte. */
  async function notifyStudent(alert: AlertRow, step: number, st: Sponsor, kind: msg.StudentMessageKind, v: msg.TreeVars) {
    const e = plan(alert, step);
    const base = `alert:${alert.id}:step:${step}:student:${st.id}`;

    // WhatsApp
    if (!(await alreadyReserved(base, "whatsapp"))) {
      const blocked = quiet ? "quiet_hours" : courier.blocked();
      if (blocked) postpone(alert, step, blocked, { channel: "whatsapp" });
      else if ((await whatsappCountSince(st.whatsapp, midnight)) >= s.maxMessagesPerDay) {
        postpone(alert, step, "daily_cap", { channel: "whatsapp", to: mask(st.whatsapp) });
      } else {
        const id = await reserve({ alertId: alert.id, channel: "whatsapp", studentId: st.id, recipient: st.whatsapp, dedupKey: base, now });
        if (id) {
          const r = await courier.whatsapp([id], st.whatsapp, msg.studentWhatsapp(kind, v), st.id);
          if (r === "sent") e.sent = true;
          if (r === "retry") e.incomplete.add(step);
        }
      }
    }

    // Push (si le collégien a activé les notifications de l'application)
    if (pushSet.has(st.id) && !(await alreadyReserved(base, "push"))) {
      if (quiet) postpone(alert, step, "quiet_hours", { channel: "push" });
      else {
        const id = await reserve({ alertId: alert.id, channel: "push", studentId: st.id, recipient: `student:${st.id}`, dedupKey: base, now });
        if (id) {
          let r: SendResult;
          try {
            r = await deps.sendPush(st.id, msg.studentPush(kind, v, st.lang));
          } catch (err) {
            r = { ok: false, error: `exception:${String((err as Error)?.message ?? err).slice(0, 150)}` };
          }
          await finish([id], r);
          if (r.ok) {
            report.sent++;
            e.sent = true;
          } else {
            report.failed++;
            deps.log({ level: "warn", event: "push_failed", alertId: alert.id, studentId: st.id, error: r.error });
          }
        }
      }
    }
  }

  /** File des messages admin : regroupés par numéro et envoyés en un seul message. */
  const adminQueue = new Map<string, { staffId: number | null; items: { alert: AlertRow; step: number; line: msg.AdminLine }[] }>();
  function queueAdmins(alert: AlertRow, step: number, recipients: AdminRecipient[], line: msg.AdminLine) {
    plan(alert, step);
    if (!recipients.length) {
      deps.log({ level: "warn", event: "no_admin_recipient", alertId: alert.id, type: alert.type });
      return;
    }
    for (const r of recipients) {
      const q = adminQueue.get(r.number) ?? { staffId: r.staffId, items: [] };
      q.items.push({ alert, step, line });
      adminQueue.set(r.number, q);
    }
  }

  const treeVars = (t: TreeCtx) => {
    const sc = schoolOf(t.schoolId);
    return { code: t.code, schoolFr: sc.nameFr, schoolAr: sc.nameAr, hours: t.late };
  };

  await phase("notify_trees", async () => {
    const day = localDay(now, tz);
    for (const a of [...open.values()]) {
      if (!a.treeId) continue;
      const t = trees.get(a.treeId);
      if (!t) continue;
      const list = sponsors.get(t.id) ?? [];
      const tv = treeVars(t);

      if (a.type === "watering_due" && a.escalation < 1) {
        if (t.h === "green") {
          plan(a, 1);
          for (const st of list) await notifyStudent(a, 1, st, "wateringDue", { ...tv, firstName: st.firstName });
        } else {
          // Déjà en retard : le message « en retard » remplace celui-ci (pas deux messages d'un coup)
          plan(a, 1);
        }
      } else if (a.type === "watering_late" && a.escalation < 1) {
        plan(a, 1);
        for (const st of list) await notifyStudent(a, 1, st, "wateringLate", { ...tv, firstName: st.firstName });
      } else if (a.type === "watering_critical" && a.escalation < 1) {
        queueAdmins(a, 1, adminsFor(t.schoolId), msg.adminCriticalLine(t.id, tv));
      } else if (a.type === "photo_missing" && a.escalation < 3) {
        const target = day >= s.photoAdminDay ? 3 : day >= s.photoRelaunchDay ? 2 : 1;
        if (target === 1 && a.escalation < 1) {
          plan(a, 1);
          for (const st of list) await notifyStudent(a, 1, st, "photoReminder", { ...tv, firstName: st.firstName });
        }
        if (target >= 2) {
          if (a.escalation < 1) plan(a, 1); // rappel dépassé : la relance le remplace
          if (a.escalation < 2) {
            plan(a, 2);
            for (const st of list) await notifyStudent(a, 2, st, "photoRelaunch", { ...tv, firstName: st.firstName });
          }
        }
        if (target === 3) queueAdmins(a, 3, adminsFor(t.schoolId), msg.adminPhotoLine(t.id, tv));
      }
    }
  });

  // g. Parrain injoignable : après les envois de cette exécution
  await phase("delivery_failed", async () => {
    const threshold = Math.max(1, s.deliveryFailThreshold);
    const failing = await db
      .select({
        id: schema.students.id,
        firstName: schema.students.firstName,
        lastName: schema.students.lastName,
        schoolId: schema.students.schoolId,
        count: schema.students.whatsappFailCount,
      })
      .from(schema.students)
      .where(and(eq(schema.students.active, true), gte(schema.students.whatsappFailCount, threshold)));
    const failingIds = new Set(failing.map((f) => f.id));

    for (const a of open.values()) {
      if (a.type === "delivery_failed" && a.studentId && !failingIds.has(a.studentId)) markResolved(a, "delivered_again");
    }
    await flushResolutions();

    for (const f of failing) {
      const a = await ensureOpen("delivery_failed", `student:${f.id}`, { studentId: f.id }, { count: f.count });
      if (a.escalation < 1) {
        const sc = schoolOf(f.schoolId);
        queueAdmins(
          a,
          1,
          adminsFor(f.schoolId),
          msg.adminDeliveryFailedLine(f.id, publicName(f.firstName, f.lastName), sc.nameFr, sc.nameAr, f.count),
        );
      }
    }
  });

  await phase("notify_admins", async () => {
    for (const [number, q] of adminQueue) {
      const pending: { id: number; item: (typeof q.items)[number] }[] = [];
      for (const item of q.items) {
        const key = `alert:${item.alert.id}:step:${item.step}:wa:${number}`;
        if (await alreadyReserved(key, "whatsapp")) continue;
        const blocked = courier.blocked();
        if (blocked) {
          postpone(item.alert, item.step, blocked, { channel: "whatsapp", to: mask(number) });
          continue;
        }
        const id = await reserve({ alertId: item.alert.id, channel: "whatsapp", staffId: q.staffId, recipient: number, dedupKey: key, now });
        if (id) pending.push({ id, item });
      }
      if (!pending.length) continue;
      const r = await courier.whatsapp(
        pending.map((p) => p.id),
        number,
        msg.adminDigest(pending.map((p) => p.item.line)),
        null,
      );
      for (const p of pending) {
        const e = plan(p.item.alert, p.item.step);
        if (r === "sent") e.sent = true;
        if (r === "retry") e.incomplete.add(p.item.step);
      }
    }
  });

  // Escalade : plus haute étape dont toutes les étapes précédentes sont terminées
  await phase("escalation", async () => {
    for (const e of steps.values()) {
      let esc = e.alert.escalation;
      const max = Math.max(...e.planned);
      for (let step = esc + 1; step <= max; step++) {
        if (e.planned.has(step) && !e.incomplete.has(step)) esc = step;
        else break;
      }
      if (esc === e.alert.escalation && !e.sent) continue;
      await db
        .update(schema.alerts)
        .set({
          escalation: sql`greatest(${schema.alerts.escalation}, ${esc})`,
          ...(e.sent ? { lastNotifiedAt: now } : {}),
        })
        .where(eq(schema.alerts.id, e.alert.id));
    }
  });

  // ─── 3. Résumé hebdomadaire ───
  await phase("weekly", async () => {
    report.weekly = await runWeekly({ now, settings: s, trees: [...trees.values()], admins, courier, deps, schools });
  });
}

export type { TreeCtx, AppSettings };
