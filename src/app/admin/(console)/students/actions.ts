"use server";

/**
 * Actions serveur — collégiens parrains et parrainages.
 * Chaque action : requireStaff → zod → périmètre collège → écriture → audit().
 * Le code de connexion n'est jamais journalisé ; il n'est renvoyé qu'une fois à l'écran.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { hashSecret } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { normalizeWhatsapp, randomStudentCode } from "@/lib/utils";
import { temporaryPeriod } from "@/lib/people/pure";
import { isUniqueViolation, sendStudentCode, str } from "@/lib/people/server";
import type { ActionResult } from "@/lib/people/types";

const Id = z.coerce.number().int().positive().max(2_147_483_647);

const StudentFields = z.object({
  schoolId: Id,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  className: z
    .string()
    .trim()
    .max(40)
    .transform((v) => v || null),
  whatsapp: z.string().trim().min(1).max(30),
  lang: z.enum(["fr", "ar"]),
});

function readStudentFields(form: FormData) {
  return StudentFields.safeParse({
    schoolId: str(form, "schoolId"),
    firstName: str(form, "firstName"),
    lastName: str(form, "lastName"),
    className: str(form, "className"),
    whatsapp: str(form, "whatsapp"),
    lang: str(form, "lang"),
  });
}

/** Charge un collégien si l'utilisateur a accès à son collège. */
async function loadStudent(u: Awaited<ReturnType<typeof requireStaff>>, idRaw: string) {
  const id = Id.safeParse(idRaw);
  if (!id.success) return null;
  const [st] = await db.select().from(schema.students).where(eq(schema.students.id, id.data)).limit(1);
  if (!st || !canAccessSchool(u, st.schoolId)) return null;
  return st;
}

async function whatsappTaken(whatsapp: string, exceptId?: number) {
  const rows = await db
    .select({ id: schema.students.id })
    .from(schema.students)
    .where(
      exceptId
        ? and(eq(schema.students.whatsapp, whatsapp), ne(schema.students.id, exceptId))
        : eq(schema.students.whatsapp, whatsapp),
    )
    .limit(1);
  return rows.length > 0;
}

async function schoolExists(id: number) {
  const [s] = await db.select({ id: schema.schools.id }).from(schema.schools).where(eq(schema.schools.id, id)).limit(1);
  return !!s;
}

// ─── Création ────────────────────────────────────────────────────────────────

export async function createStudentAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const p = readStudentFields(form);
  if (!p.success) return { ok: false, error: "errInvalid" };
  const d = p.data;
  if (!canAccessSchool(u, d.schoolId) || !(await schoolExists(d.schoolId))) return { ok: false, error: "errForbidden" };

  const whatsapp = normalizeWhatsapp(d.whatsapp);
  if (!whatsapp) return { ok: false, error: "errWhatsappInvalid" };
  if (await whatsappTaken(whatsapp)) return { ok: false, error: "errWhatsappTaken" };

  const code = randomStudentCode();
  let id: number;
  try {
    const [row] = await db
      .insert(schema.students)
      .values({
        schoolId: d.schoolId,
        firstName: d.firstName,
        lastName: d.lastName,
        className: d.className,
        whatsapp,
        lang: d.lang,
        codeHash: await hashSecret(code),
      })
      .returning({ id: schema.students.id });
    id = row.id;
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "errWhatsappTaken" };
    throw e;
  }

  const sent = await sendStudentCode({ id, firstName: d.firstName, whatsapp, lang: d.lang }, code, u.id);
  await audit({ kind: "staff", id: u.id }, "create", "student", id, {
    schoolId: d.schoolId,
    firstName: d.firstName,
    lastName: d.lastName,
    className: d.className,
    lang: d.lang,
    codeSentWhatsapp: sent.ok,
  });
  return { ok: true, msg: "studentCreated", code, waOk: sent.ok, waError: sent.error, id };
}

// ─── Modification ────────────────────────────────────────────────────────────

export async function updateStudentAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const st = await loadStudent(u, str(form, "id"));
  if (!st) return { ok: false, error: "errNotFound" };
  const p = readStudentFields(form);
  if (!p.success) return { ok: false, error: "errInvalid" };
  const d = p.data;

  if (d.schoolId !== st.schoolId) {
    if (!canAccessSchool(u, d.schoolId) || !(await schoolExists(d.schoolId))) return { ok: false, error: "errForbidden" };
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.sponsorships)
      .where(
        and(
          eq(schema.sponsorships.studentId, st.id),
          or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, new Date())),
        ),
      );
    if (n > 0) return { ok: false, error: "errSchoolChangeSponsored" };
  }

  const whatsapp = normalizeWhatsapp(d.whatsapp);
  if (!whatsapp) return { ok: false, error: "errWhatsappInvalid" };
  if (await whatsappTaken(whatsapp, st.id)) return { ok: false, error: "errWhatsappTaken" };

  const changes: Record<string, unknown> = {};
  const next = { ...d, whatsapp };
  for (const k of ["schoolId", "firstName", "lastName", "className", "whatsapp", "lang"] as const) {
    if (next[k] !== st[k]) changes[k] = k === "whatsapp" ? "changed" : next[k];
  }
  if (!Object.keys(changes).length) return { ok: true, msg: "noChange" };

  try {
    await db
      .update(schema.students)
      .set({
        ...next,
        // Nouveau numéro : on repart d'un état « joignable »
        ...(whatsapp !== st.whatsapp ? { whatsappFailedAt: null, whatsappFailCount: 0 } : {}),
      })
      .where(eq(schema.students.id, st.id));
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "errWhatsappTaken" };
    throw e;
  }
  await audit({ kind: "staff", id: u.id }, "update", "student", st.id, changes);
  refresh();
  return { ok: true, msg: "saved" };
}

// ─── Code de connexion ───────────────────────────────────────────────────────

export async function resetStudentCodeAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const st = await loadStudent(u, str(form, "id"));
  if (!st) return { ok: false, error: "errNotFound" };

  const code = randomStudentCode();
  await db
    .update(schema.students)
    .set({ codeHash: await hashSecret(code), failedAttempts: 0, lockedUntil: null })
    .where(eq(schema.students.id, st.id));
  await revokeAllSessions("student", st.id);
  const sent = await sendStudentCode(st, code, u.id);
  await audit({ kind: "staff", id: u.id }, "reset_code", "student", st.id, { codeSentWhatsapp: sent.ok });
  refresh();
  return { ok: true, code, waOk: sent.ok, waError: sent.error, id: st.id };
}

// ─── Activation ──────────────────────────────────────────────────────────────

export async function setStudentActiveAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const st = await loadStudent(u, str(form, "id"));
  if (!st) return { ok: false, error: "errNotFound" };
  const active = z.enum(["0", "1"]).safeParse(str(form, "active"));
  if (!active.success) return { ok: false, error: "errInvalid" };
  const value = active.data === "1";

  await db.update(schema.students).set({ active: value }).where(eq(schema.students.id, st.id));
  if (!value) await revokeAllSessions("student", st.id);
  await audit({ kind: "staff", id: u.id }, value ? "reactivate" : "deactivate", "student", st.id);
  refresh();
  return { ok: true, msg: value ? "reactivated" : "deactivated" };
}

// ─── Parrainages ─────────────────────────────────────────────────────────────

export async function addSponsorshipsAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const st = await loadStudent(u, str(form, "id"));
  if (!st) return { ok: false, error: "errNotFound" };
  if (!st.active) return { ok: false, error: "errStudentInactive" };

  const ids = z
    .array(Id)
    .min(1)
    .max(200)
    .safeParse(form.getAll("treeIds").map(String));
  if (!ids.success) return { ok: false, error: "errNoTreeSelected" };
  const treeIds = [...new Set(ids.data)];

  // Arbres vivants du collège du collégien uniquement
  const eligible = await db
    .select({ id: schema.trees.id })
    .from(schema.trees)
    .where(
      and(
        inArray(schema.trees.id, treeIds),
        eq(schema.trees.schoolId, st.schoolId),
        eq(schema.trees.status, "alive"),
      ),
    );
  if (eligible.length !== treeIds.length) return { ok: false, error: "errTreeNotEligible" };

  // Déjà parrain permanent en cours : on ignore
  const now = new Date();
  const existing = await db
    .select({ treeId: schema.sponsorships.treeId })
    .from(schema.sponsorships)
    .where(
      and(
        eq(schema.sponsorships.studentId, st.id),
        inArray(schema.sponsorships.treeId, treeIds),
        eq(schema.sponsorships.temporary, false),
        or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, now)),
      ),
    );
  const skip = new Set(existing.map((e) => e.treeId));
  const toAdd = treeIds.filter((t) => !skip.has(t));

  if (toAdd.length) {
    const rows = await db
      .insert(schema.sponsorships)
      .values(toAdd.map((treeId) => ({ treeId, studentId: st.id, temporary: false })))
      .returning({ id: schema.sponsorships.id, treeId: schema.sponsorships.treeId });
    for (const r of rows) {
      await audit({ kind: "staff", id: u.id }, "create", "sponsorship", r.id, { treeId: r.treeId, studentId: st.id });
    }
  }
  refresh();
  return { ok: true, msg: "treesAttached", vars: { n: toAdd.length } };
}

export async function removeSponsorshipAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const sid = Id.safeParse(str(form, "sponsorshipId"));
  if (!sid.success) return { ok: false, error: "errInvalid" };
  const [sp] = await db
    .select({
      id: schema.sponsorships.id,
      treeId: schema.sponsorships.treeId,
      studentId: schema.sponsorships.studentId,
      startsAt: schema.sponsorships.startsAt,
      endsAt: schema.sponsorships.endsAt,
      schoolId: schema.students.schoolId,
    })
    .from(schema.sponsorships)
    .innerJoin(schema.students, eq(schema.students.id, schema.sponsorships.studentId))
    .where(eq(schema.sponsorships.id, sid.data))
    .limit(1);
  if (!sp || !canAccessSchool(u, sp.schoolId)) return { ok: false, error: "errNotFound" };

  const now = new Date();
  if (sp.startsAt > now) {
    // Pas encore commencé : on supprime simplement
    await db.delete(schema.sponsorships).where(eq(schema.sponsorships.id, sp.id));
    await audit({ kind: "staff", id: u.id }, "delete", "sponsorship", sp.id, { treeId: sp.treeId, studentId: sp.studentId });
  } else if (!sp.endsAt || sp.endsAt > now) {
    // En cours : on le clôt (l'historique est conservé)
    await db.update(schema.sponsorships).set({ endsAt: now }).where(eq(schema.sponsorships.id, sp.id));
    await audit({ kind: "staff", id: u.id }, "end", "sponsorship", sp.id, { treeId: sp.treeId, studentId: sp.studentId });
  }
  refresh();
  return { ok: true, msg: "sponsorshipRemoved" };
}

/** Parrainage temporaire : confie un des arbres du collégien `id` à un autre collégien pour une période. */
export async function addTemporarySponsorshipAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const st = await loadStudent(u, str(form, "id"));
  if (!st) return { ok: false, error: "errNotFound" };

  const p = z
    .object({
      treeId: Id,
      substituteId: Id,
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .safeParse({ treeId: str(form, "treeId"), substituteId: str(form, "substituteId"), from: str(form, "from"), to: str(form, "to") });
  if (!p.success) return { ok: false, error: "errInvalid" };
  const d = p.data;

  const settings = await getSettings();
  const period = temporaryPeriod(d.from, d.to, settings.timezone, new Date());
  if (!period) return { ok: false, error: "errDates" };

  // L'arbre doit être un arbre vivant actuellement parrainé par ce collégien
  const now = new Date();
  const [own] = await db
    .select({ id: schema.sponsorships.id })
    .from(schema.sponsorships)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.sponsorships.treeId))
    .where(
      and(
        eq(schema.sponsorships.studentId, st.id),
        eq(schema.sponsorships.treeId, d.treeId),
        eq(schema.trees.status, "alive"),
        or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, now)),
      ),
    )
    .limit(1);
  if (!own) return { ok: false, error: "errTreeNotEligible" };

  const [sub] = await db.select().from(schema.students).where(eq(schema.students.id, d.substituteId)).limit(1);
  if (!sub || sub.id === st.id || !sub.active || sub.schoolId !== st.schoolId) return { ok: false, error: "errSubstitute" };

  // Chevauchement avec un parrainage existant du remplaçant sur cet arbre
  const [overlap] = await db
    .select({ id: schema.sponsorships.id })
    .from(schema.sponsorships)
    .where(
      and(
        eq(schema.sponsorships.studentId, sub.id),
        eq(schema.sponsorships.treeId, d.treeId),
        lt(schema.sponsorships.startsAt, period.endsAt),
        or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, period.startsAt)),
      ),
    )
    .limit(1);
  if (overlap) return { ok: false, error: "errAlreadySponsor" };

  const [row] = await db
    .insert(schema.sponsorships)
    .values({ treeId: d.treeId, studentId: sub.id, temporary: true, startsAt: period.startsAt, endsAt: period.endsAt })
    .returning({ id: schema.sponsorships.id });
  await audit({ kind: "staff", id: u.id }, "create_temporary", "sponsorship", row.id, {
    treeId: d.treeId,
    studentId: sub.id,
    replacing: st.id,
    startsAt: period.startsAt.toISOString(),
    endsAt: period.endsAt.toISOString(),
  });
  refresh();
  return { ok: true, msg: "tempCreated" };
}
