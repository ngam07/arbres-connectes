"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff, type StaffUser } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { savePhoto } from "@/lib/uploads";
import { activeSponsorshipWhere } from "@/lib/trees";
import { randomToken, treeCode } from "@/lib/utils";
import { formNumber } from "@/lib/admin-core/scope";
import { echo, zodFields, type CoreFormState } from "@/lib/admin-core/form-state";

const Watering = {
  waterLiters: z.number().positive().max(1000),
  intervalDaysHot: z.number().min(0.25).max(60),
  intervalDaysCool: z.number().min(0.25).max(60),
};

const UnitSchema = z.object({
  schoolId: z.number().int().positive(),
  speciesId: z.number().int().positive(),
  ...Watering,
});

const BatchSchema = z.object({
  schoolId: z.number().int().positive(),
  speciesId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(200),
});

const WateringSchema = z.object({ id: z.number().int().positive(), ...Watering });
const IdSchema = z.number().int().positive();
const NoteSchema = z.string().trim().max(500);

const actor = (u: StaffUser) => ({ kind: "staff" as const, id: u.id });

/** Vérifie que le collège existe et que l'utilisateur y a accès. */
async function checkSchool(u: StaffUser, schoolId: number): Promise<CoreFormState | null> {
  if (!canAccessSchool(u, schoolId)) return { error: "errForbidden" };
  const [s] = await db.select({ id: schema.schools.id }).from(schema.schools).where(eq(schema.schools.id, schoolId)).limit(1);
  return s ? null : { error: "errInvalid", fields: { schoolId: "errInvalid" } };
}

async function getSpecies(id: number) {
  const [s] = await db.select().from(schema.species).where(eq(schema.species.id, id)).limit(1);
  return s ?? null;
}

/** Arbre + contrôle d'accès au collège. */
async function loadTree(u: StaffUser, id: number) {
  const [t] = await db.select().from(schema.trees).where(eq(schema.trees.id, id)).limit(1);
  if (!t) return { error: { error: "errNotFound" } as CoreFormState };
  if (!canAccessSchool(u, t.schoolId)) return { error: { error: "errForbidden" } as CoreFormState };
  return { tree: t };
}

// ─── Création unitaire ───────────────────────────────────────────────────────

export async function createTreeAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("team");
  const p = UnitSchema.safeParse({
    schoolId: formNumber(form, "schoolId"),
    speciesId: formNumber(form, "speciesId"),
    waterLiters: formNumber(form, "waterLiters"),
    intervalDaysHot: formNumber(form, "intervalDaysHot"),
    intervalDaysCool: formNumber(form, "intervalDaysCool"),
  });
  if (!p.success) return { error: "errInvalid", fields: zodFields(p.error.issues), values: echo(form) };
  const bad = await checkSchool(user, p.data.schoolId);
  if (bad) return { ...bad, values: echo(form) };
  if (!(await getSpecies(p.data.speciesId))) return { error: "errInvalid", fields: { speciesId: "errInvalid" }, values: echo(form) };

  // ID et date de plantation posés par la base ; jeton QR secret.
  const [row] = await db
    .insert(schema.trees)
    .values({ ...p.data, qrToken: randomToken() })
    .returning({ id: schema.trees.id });
  await audit(actor(user), "create", "tree", row.id, { ...p.data, code: treeCode(row.id) });
  revalidatePath("/admin/trees");
  redirect(`/admin/trees/${row.id}`);
}

// ─── Création en lot ─────────────────────────────────────────────────────────

export async function createBatchAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("team");
  const p = BatchSchema.safeParse({
    schoolId: formNumber(form, "schoolId"),
    speciesId: formNumber(form, "speciesId"),
    quantity: formNumber(form, "quantity"),
  });
  if (!p.success) return { error: "errInvalid", fields: zodFields(p.error.issues, { quantity: "errQuantity" }), values: echo(form) };
  const bad = await checkSchool(user, p.data.schoolId);
  if (bad) return { ...bad, values: echo(form) };
  const sp = await getSpecies(p.data.speciesId);
  if (!sp) return { error: "errInvalid", fields: { speciesId: "errInvalid" }, values: echo(form) };

  const values = Array.from({ length: p.data.quantity }, () => ({
    schoolId: p.data.schoolId,
    speciesId: sp.id,
    waterLiters: sp.waterLiters,
    intervalDaysHot: sp.intervalDaysHot,
    intervalDaysCool: sp.intervalDaysCool,
    qrToken: randomToken(),
  }));
  // Tout ou rien : une transaction pour le lot.
  const ids = await db.transaction(async (tx) => {
    const rows = await tx.insert(schema.trees).values(values).returning({ id: schema.trees.id });
    return rows.map((r) => r.id).sort((a, b) => a - b);
  });
  await audit(actor(user), "create_batch", "tree", null, {
    schoolId: p.data.schoolId,
    speciesId: sp.id,
    count: ids.length,
    ids,
  });
  revalidatePath("/admin/trees");
  redirect(`/admin/trees/new?batch=${ids.join(",")}`);
}

// ─── Valeurs d'arrosage ──────────────────────────────────────────────────────

export async function updateWateringAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("team");
  const p = WateringSchema.safeParse({
    id: formNumber(form, "id"),
    waterLiters: formNumber(form, "waterLiters"),
    intervalDaysHot: formNumber(form, "intervalDaysHot"),
    intervalDaysCool: formNumber(form, "intervalDaysCool"),
  });
  if (!p.success) return { error: "errInvalid", fields: zodFields(p.error.issues), values: echo(form) };
  const r = await loadTree(user, p.data.id);
  if (!r.tree) return r.error;
  const { id, ...values } = p.data;
  await db.update(schema.trees).set(values).where(eq(schema.trees.id, id));
  await audit(actor(user), "update_watering", "tree", id, {
    before: { waterLiters: r.tree.waterLiters, intervalDaysHot: r.tree.intervalDaysHot, intervalDaysCool: r.tree.intervalDaysCool },
    after: values,
  });
  revalidatePath(`/admin/trees/${id}`);
  return { success: "wateringSaved" };
}

// ─── Arbre mort ──────────────────────────────────────────────────────────────

/** Enregistre la photo obligatoire ; null si absente ou invalide. */
async function requiredPhoto(form: FormData): Promise<string | null> {
  const f = form.get("photo");
  if (!(f instanceof File) || f.size === 0) return null;
  try {
    return await savePhoto(f, "trees");
  } catch {
    return null;
  }
}

export async function declareDeadAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("team");
  const id = IdSchema.safeParse(formNumber(form, "id"));
  const note = NoteSchema.safeParse(form.get("note") ?? "");
  if (!id.success || !note.success) return { error: "errInvalid" };
  const r = await loadTree(user, id.data);
  if (!r.tree) return r.error;
  if (r.tree.status !== "alive") return { error: "errNotAlive" };
  const photo = await requiredPhoto(form);
  if (!photo) return { error: "errPhoto", fields: { photo: "errPhoto" } };

  await db
    .update(schema.trees)
    .set({ status: "dead", deadAt: new Date(), deadPhoto: photo, deadNote: note.data || null })
    .where(eq(schema.trees.id, id.data));
  await audit(actor(user), "declare_dead", "tree", id.data, { photo, note: note.data || null });
  revalidatePath(`/admin/trees/${id.data}`);
  revalidatePath("/admin/trees");
  redirect(`/admin/trees/${id.data}`);
}

// ─── Remplacement ────────────────────────────────────────────────────────────

/**
 * Remplace un arbre : nouvel arbre (même collège, même espèce, mêmes valeurs d'arrosage),
 * ancien arbre « replaced », parrainages actifs recopiés sur le nouvel arbre.
 * Les anciens parrainages sont clos (endsAt = maintenant) mais conservés : l'historique reste intact.
 */
export async function replaceTreeAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("team");
  const id = IdSchema.safeParse(formNumber(form, "id"));
  const note = NoteSchema.safeParse(form.get("note") ?? "");
  if (!id.success || !note.success) return { error: "errInvalid" };
  const r = await loadTree(user, id.data);
  if (!r.tree) return r.error;
  const old = r.tree;
  if (old.status === "replaced") return { error: "errAlreadyReplaced" };

  // Un arbre encore vivant doit être documenté par une photo avant d'être remplacé.
  let photo: string | null = null;
  if (old.status === "alive") {
    photo = await requiredPhoto(form);
    if (!photo) return { error: "errPhoto", fields: { photo: "errPhoto" } };
  }

  const result = await db.transaction(async (tx) => {
    // Verrou : évite deux remplacements simultanés du même arbre.
    const [locked] = await tx.select({ status: schema.trees.status }).from(schema.trees)
      .where(eq(schema.trees.id, old.id)).for("update");
    if (!locked || locked.status === "replaced") return null;

    const [created] = await tx
      .insert(schema.trees)
      .values({
        schoolId: old.schoolId,
        speciesId: old.speciesId,
        waterLiters: old.waterLiters,
        intervalDaysHot: old.intervalDaysHot,
        intervalDaysCool: old.intervalDaysCool,
        qrToken: randomToken(),
        replacesTreeId: old.id,
      })
      .returning({ id: schema.trees.id });

    await tx
      .update(schema.trees)
      .set({
        status: "replaced",
        deadAt: old.deadAt ?? new Date(),
        ...(photo ? { deadPhoto: photo, deadNote: note.data || null } : {}),
      })
      .where(eq(schema.trees.id, old.id));

    const active = await tx.select().from(schema.sponsorships).where(activeSponsorshipWhere(old.id));
    if (active.length) {
      await tx.insert(schema.sponsorships).values(
        active.map((s) => ({ treeId: created.id, studentId: s.studentId, temporary: s.temporary, endsAt: s.endsAt })),
      );
      await tx
        .update(schema.sponsorships)
        .set({ endsAt: sql`now()` })
        .where(activeSponsorshipWhere(old.id));
    }
    return { newId: created.id, sponsors: active.map((s) => s.studentId) };
  });
  if (!result) return { error: "errAlreadyReplaced" };

  await audit(actor(user), "replace", "tree", old.id, {
    newTreeId: result.newId,
    copiedSponsors: result.sponsors,
    photo,
  });
  await audit(actor(user), "create", "tree", result.newId, { replacesTreeId: old.id, schoolId: old.schoolId, speciesId: old.speciesId });
  revalidatePath("/admin/trees");
  redirect(`/admin/trees/${result.newId}`);
}
