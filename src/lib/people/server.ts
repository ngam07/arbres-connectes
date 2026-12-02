import "server-only";
import { asc, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { schoolFilter, type StaffUser } from "@/lib/auth/dal";
import { sendWhatsapp } from "@/lib/alerts/channels/whatsapp";
import { rateLimit } from "@/lib/auth/rate-limit";
import type { Lang } from "@/lib/i18n/core";
import { buildCodeMessage } from "./pure";

/** Collèges visibles par l'utilisateur (tous pour admin / super admin). */
export async function visibleSchools(u: StaffUser) {
  return db
    .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr })
    .from(schema.schools)
    .where(schoolFilter(u))
    .orderBy(asc(schema.schools.nameFr));
}

/** Filtre SQL : collégiens des collèges de l'utilisateur (undefined = tous). */
export function studentScope(u: StaffUser) {
  if (u.schoolIds === null) return undefined;
  return inArray(schema.students.schoolId, u.schoolIds.length ? u.schoolIds : [-1]);
}

/** Vrai si l'erreur PostgreSQL est une violation d'unicité. */
export function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Envoie le code de connexion par WhatsApp (FR + AR) et journalise l'envoi
 * dans `deliveries` (sans le code). Ne lève jamais d'exception.
 */
export async function sendStudentCode(
  student: { id: number; firstName: string; whatsapp: string; lang: Lang },
  code: string,
  staffId?: number,
): Promise<{ ok: boolean; error?: string }> {
  const appUrl = process.env.APP_URL ?? "";
  let result: { ok: boolean; error?: string };
  // Garde-fous anti-spam (audit F-04) : 3 codes par collégien et par jour, 30 par membre et par heure.
  // Au-delà, aucun WhatsApp n'est envoyé : le code reste affiché à l'écran pour être remis en main propre.
  const allowed =
    (await rateLimit(`code:student:${student.id}`, 3, 86_400)) &&
    (staffId === undefined || (await rateLimit(`code:staff:${staffId}`, 30, 3_600)));
  if (!allowed) return { ok: false, error: "rate_limited" };
  try {
    const r = await sendWhatsapp(student.whatsapp, buildCodeMessage(student.lang, student.firstName, code, appUrl));
    result = r.ok ? { ok: true } : { ok: false, error: r.error };
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "send_error" };
  }
  try {
    await db.insert(schema.deliveries).values({
      channel: "whatsapp",
      studentId: student.id,
      recipient: student.whatsapp,
      dedupKey: `login_code:${student.id}:${Date.now()}`,
      status: result.ok ? "sent" : "failed",
      error: result.ok ? null : (result.error ?? null),
    });
  } catch {
    // le journal ne doit pas bloquer la remise du code
  }
  return result;
}

/** Lecture d'un champ texte d'un FormData (chaîne vide si absent). */
export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}
