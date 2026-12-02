import "server-only";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { burnTime, verifySecret } from "./password";
import { createSession } from "./session";
import { clientIp, rateLimit } from "./rate-limit";
import { audit } from "@/lib/audit";
import { normalizeWhatsapp, publicName } from "@/lib/utils";
import { sendWhatsapp } from "@/lib/alerts/channels/whatsapp";
import { getSettings } from "@/lib/settings";

/**
 * Protection contre la force brute (audit F-02 / F-03) :
 * 1. limite par IP réelle et limite PAR IDENTIFIANT saisi (existant ou non) —
 *    (pas de limite globale : elle permettrait de bloquer tout le monde, audit R-1)
 *    compteurs atomiques en base, donc insensibles aux requêtes simultanées ;
 * 2. collégien : après 20 échecs cumulés sans réussite, le compte reste fermé jusqu'à
 *    la réinitialisation du code par l'équipe (au plus 20 codes testés sur 1 000 000) ;
 *    console : blocage d'1 h après 10 échecs consécutifs ;
 * 3. réponse identique que le compte existe ou non (un compte fermé répond « invalide ») ;
 *    quand un compte collégien est fermé, les admins sont prévenus tout de suite (audit R-2).
 */
const WINDOW = 15 * 60;
const PER_ID_MAX = 5;
const STUDENT_HARD_LIMIT = 20;
const STAFF_LOCK_AFTER = 10;
const STAFF_LOCK_MS = 60 * 60_000;

export type LoginResult = { ok: true } | { ok: false; error: "invalid" | "locked" | "rate_limited" };

export async function loginStaff(email: string, password: string): Promise<LoginResult> {
  const ip = await clientIp();
  const id = email.trim().toLowerCase();
  if (
    !(await rateLimit(`login:staff:ip:${ip}`, 20, WINDOW)) ||
    !(await rateLimit(`login:staff:id:${id}`, PER_ID_MAX, WINDOW))
  ) {
    await burnTime(password);
    return { ok: false, error: "rate_limited" };
  }

  const [user] = await db
    .select()
    .from(schema.staffUsers)
    .where(sql`lower(${schema.staffUsers.email}) = ${id}`)
    .limit(1);

  if (!user || !user.active) {
    await burnTime(password);
    return { ok: false, error: "invalid" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await burnTime(password);
    return { ok: false, error: "rate_limited" };
  }

  if (!(await verifySecret(password, user.passwordHash))) {
    // Incrément atomique : correct même avec des essais simultanés
    const [r] = await db
      .update(schema.staffUsers)
      .set({ failedAttempts: sql`${schema.staffUsers.failedAttempts} + 1` })
      .where(eq(schema.staffUsers.id, user.id))
      .returning({ fails: schema.staffUsers.failedAttempts });
    if ((r?.fails ?? 0) >= STAFF_LOCK_AFTER) {
      await db
        .update(schema.staffUsers)
        .set({ failedAttempts: 0, lockedUntil: new Date(Date.now() + STAFF_LOCK_MS) })
        .where(eq(schema.staffUsers.id, user.id));
      await audit(null, "login_locked", "staff", user.id);
    } else {
      await audit(null, "login_failed", "staff", user.id);
    }
    return { ok: false, error: "invalid" };
  }

  await db
    .update(schema.staffUsers)
    .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.staffUsers.id, user.id));
  await createSession("staff", user.id);
  await audit({ kind: "staff", id: user.id }, "login", "staff", user.id);
  return { ok: true };
}

export async function loginStudent(whatsappInput: string, code: string): Promise<LoginResult> {
  const ip = await clientIp();
  const whatsapp = normalizeWhatsapp(whatsappInput);
  const id = whatsapp ?? whatsappInput.replace(/\s/g, "").slice(0, 30);
  if (
    !(await rateLimit(`login:student:ip:${ip}`, 30, WINDOW)) ||
    !(await rateLimit(`login:student:id:${id}`, PER_ID_MAX, WINDOW))
  ) {
    await burnTime(code);
    return { ok: false, error: "rate_limited" };
  }

  const [st] = whatsapp
    ? await db.select().from(schema.students).where(eq(schema.students.whatsapp, whatsapp)).limit(1)
    : [];

  if (!st || !st.active) {
    await burnTime(code);
    return { ok: false, error: "invalid" };
  }
  if (st.failedAttempts >= STUDENT_HARD_LIMIT) {
    // Fermé jusqu'à réinitialisation du code par l'équipe : même réponse qu'un numéro inconnu.
    await burnTime(code);
    return { ok: false, error: "invalid" };
  }

  if (!(await verifySecret(code.trim(), st.codeHash))) {
    const [r] = await db
      .update(schema.students)
      .set({ failedAttempts: sql`${schema.students.failedAttempts} + 1` })
      .where(eq(schema.students.id, st.id))
      .returning({ fails: schema.students.failedAttempts });
    if ((r?.fails ?? 0) === STUDENT_HARD_LIMIT) {
      await db.update(schema.students).set({ lockedUntil: new Date("2999-01-01") }).where(eq(schema.students.id, st.id));
      await audit(null, "login_locked", "student", st.id);
      // Sans attendre : la réponse au collégien n'est pas retardée par WhatsApp
      void notifyAdminsLocked(st.id, st.schoolId, st.firstName, st.lastName);
    }
    return { ok: false, error: "invalid" };
  }

  await db
    .update(schema.students)
    .set({ failedAttempts: 0, lockedUntil: null, lastSeenAt: new Date() })
    .where(eq(schema.students.id, st.id));
  await createSession("student", st.id);
  await audit({ kind: "student", id: st.id }, "login", "student", st.id);
  return { ok: true };
}

/** Prévient les admins (et l'équipe du collège) qu'un compte collégien vient d'être fermé. */
async function notifyAdminsLocked(studentId: number, schoolId: number, firstName: string, lastName: string) {
  try {
    const appUrl = process.env.APP_URL ?? "";
    const staff = await db
      .select({ id: schema.staffUsers.id, role: schema.staffUsers.role, whatsapp: schema.staffUsers.whatsapp })
      .from(schema.staffUsers)
      .where(and(eq(schema.staffUsers.active, true), isNotNull(schema.staffUsers.whatsapp)));
    const teamIds = new Set(
      (await db.select({ staffId: schema.staffSchools.staffId }).from(schema.staffSchools).where(eq(schema.staffSchools.schoolId, schoolId))).map((r) => r.staffId),
    );
    const name = publicName(firstName, lastName);
    const text =
      `Arbres Connectés : le compte de ${name} est fermé après 20 codes faux. Donnez-lui un nouveau code : ${appUrl}/admin/students/${studentId}\n` +
      `الأشجار المتصلة: تم إغلاق حساب \u2068${name}\u2069 بعد 20 رمزا خاطئا. أعطه رمزا جديدا: ${appUrl}/admin/students/${studentId}`;
    const numbers = new Set<string>();
    for (const s of staff) {
      if (s.role === "team" && !teamIds.has(s.id)) continue;
      numbers.add(s.whatsapp!);
    }
    for (const n of (await getSettings()).adminWhatsapps) numbers.add(n);
    for (const to of numbers) {
      if (!(await rateLimit(`locked_notice:${to}`, 20, 86_400))) continue;
      const r = await sendWhatsapp(to, text);
      await db.insert(schema.deliveries).values({
        channel: "whatsapp",
        studentId,
        recipient: to,
        dedupKey: `locked:${studentId}:${Date.now()}:${to}`,
        status: r.ok ? "sent" : "failed",
        error: r.ok ? null : r.error,
      });
    }
  } catch (e) {
    console.error(JSON.stringify({ src: "login", level: "error", event: "lock_notice_failed", error: String(e) }));
  }
}
