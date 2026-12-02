"use server";

/**
 * Actions serveur — sous-utilisateurs de la console (super admin uniquement).
 * Garde-fous : on ne se désactive pas soi-même ; il reste toujours un super admin actif.
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { hashSecret, passwordProblem } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { normalizeWhatsapp } from "@/lib/utils";
import { isUniqueViolation, str } from "@/lib/people/server";
import type { ActionResult } from "@/lib/people/types";
import type { PeopleKey } from "@/lib/i18n/dict/admin-people";

const Id = z.coerce.number().int().positive().max(2_147_483_647);

const Fields = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(["super_admin", "admin", "team"]),
  whatsapp: z.string().trim().max(30),
  lang: z.enum(["fr", "ar"]),
  schoolIds: z.array(Id).max(500),
  active: z.boolean(),
});

function readFields(form: FormData) {
  return Fields.safeParse({
    name: str(form, "name"),
    email: str(form, "email"),
    role: str(form, "role"),
    whatsapp: str(form, "whatsapp"),
    lang: str(form, "lang"),
    schoolIds: form.getAll("schoolIds").map(String),
    active: str(form, "active") === "1",
  });
}

function pwError(pw: string): PeopleKey | null {
  const p = passwordProblem(pw);
  if (p === "password_too_short") return "errPasswordShort";
  if (p) return "errPasswordWeak";
  return null;
}

async function emailTaken(email: string, exceptId?: number) {
  const rows = await db
    .select({ id: schema.staffUsers.id })
    .from(schema.staffUsers)
    .where(
      and(
        sql`lower(${schema.staffUsers.email}) = ${email}`,
        exceptId ? ne(schema.staffUsers.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Garde uniquement les collèges existants. */
async function existingSchools(ids: number[]) {
  if (!ids.length) return [];
  const rows = await db.select({ id: schema.schools.id }).from(schema.schools);
  const ok = new Set(rows.map((r) => r.id));
  return [...new Set(ids)].filter((i) => ok.has(i));
}

export async function createUserAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const me = await requireStaff("super_admin");
  const p = readFields(form);
  if (!p.success) return { ok: false, error: "errInvalid" };
  const d = p.data;
  const password = str(form, "password");
  const pe = pwError(password);
  if (pe) return { ok: false, error: pe };
  const whatsapp = d.whatsapp ? normalizeWhatsapp(d.whatsapp) : null;
  if (d.whatsapp && !whatsapp) return { ok: false, error: "errWhatsappInvalid" };
  const schoolIds = d.role === "team" ? await existingSchools(d.schoolIds) : [];
  if (d.role === "team" && schoolIds.length === 0) return { ok: false, error: "errTeamNeedsSchool" };
  if (await emailTaken(d.email)) return { ok: false, error: "errEmailTaken" };

  let id: number;
  try {
    id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.staffUsers)
        .values({ name: d.name, email: d.email, role: d.role, whatsapp, lang: d.lang, passwordHash: await hashSecret(password) })
        .returning({ id: schema.staffUsers.id });
      if (schoolIds.length) await tx.insert(schema.staffSchools).values(schoolIds.map((schoolId) => ({ staffId: row.id, schoolId })));
      return row.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "errEmailTaken" };
    throw e;
  }
  await audit({ kind: "staff", id: me.id }, "create", "staff", id, { name: d.name, email: d.email, role: d.role, schoolIds });
  refresh();
  return { ok: true, msg: "userCreated", id };
}

export async function updateUserAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const me = await requireStaff("super_admin");
  const id = Id.safeParse(str(form, "id"));
  if (!id.success) return { ok: false, error: "errInvalid" };
  const [cur] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, id.data)).limit(1);
  if (!cur) return { ok: false, error: "errNotFound" };
  const p = readFields(form);
  if (!p.success) return { ok: false, error: "errInvalid" };
  const d = p.data;

  if (cur.id === me.id && !d.active) return { ok: false, error: "errSelfDeactivate" };
  // Retirer un super admin actif (rôle ou désactivation) : il doit en rester un autre
  const losesSuper = cur.role === "super_admin" && cur.active && (d.role !== "super_admin" || !d.active);
  if (losesSuper) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.staffUsers)
      .where(and(eq(schema.staffUsers.role, "super_admin"), eq(schema.staffUsers.active, true), ne(schema.staffUsers.id, cur.id)));
    if (n === 0) return { ok: false, error: "errLastSuperAdmin" };
  }
  const whatsapp = d.whatsapp ? normalizeWhatsapp(d.whatsapp) : null;
  if (d.whatsapp && !whatsapp) return { ok: false, error: "errWhatsappInvalid" };
  const schoolIds = d.role === "team" ? await existingSchools(d.schoolIds) : [];
  if (d.role === "team" && schoolIds.length === 0) return { ok: false, error: "errTeamNeedsSchool" };
  if (await emailTaken(d.email, cur.id)) return { ok: false, error: "errEmailTaken" };

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.staffUsers)
        .set({ name: d.name, email: d.email, role: d.role, whatsapp, lang: d.lang, active: d.active })
        .where(eq(schema.staffUsers.id, cur.id));
      await tx.delete(schema.staffSchools).where(eq(schema.staffSchools.staffId, cur.id));
      if (schoolIds.length) await tx.insert(schema.staffSchools).values(schoolIds.map((schoolId) => ({ staffId: cur.id, schoolId })));
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "errEmailTaken" };
    throw e;
  }
  // Désactivation ou changement de droits : on ferme ses sessions
  if (!d.active || d.role !== cur.role) await revokeAllSessions("staff", cur.id);
  await audit({ kind: "staff", id: me.id }, cur.active && !d.active ? "deactivate" : !cur.active && d.active ? "reactivate" : "update", "staff", cur.id, {
    name: d.name,
    email: d.email,
    role: d.role,
    active: d.active,
    schoolIds,
  });
  refresh();
  return { ok: true, msg: "saved" };
}

export async function resetUserPasswordAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const me = await requireStaff("super_admin");
  const id = Id.safeParse(str(form, "id"));
  if (!id.success) return { ok: false, error: "errInvalid" };
  const password = str(form, "password");
  const pe = pwError(password);
  if (pe) return { ok: false, error: pe };
  const [cur] = await db.select({ id: schema.staffUsers.id }).from(schema.staffUsers).where(eq(schema.staffUsers.id, id.data)).limit(1);
  if (!cur) return { ok: false, error: "errNotFound" };

  await db
    .update(schema.staffUsers)
    .set({ passwordHash: await hashSecret(password), failedAttempts: 0, lockedUntil: null })
    .where(eq(schema.staffUsers.id, cur.id));
  // Ses autres sessions sont fermées (si c'est soi-même, il faudra se reconnecter)
  await revokeAllSessions("staff", cur.id);
  await audit({ kind: "staff", id: me.id }, "reset_password", "staff", cur.id);
  refresh();
  return { ok: true, msg: "passwordReset" };
}
