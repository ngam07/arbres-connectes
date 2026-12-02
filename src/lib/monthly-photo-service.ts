import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Student } from "@/lib/auth/dal";
import { getSettings } from "@/lib/settings";
import { localMonthKey } from "@/lib/domain/watering";
import { savePhoto } from "@/lib/uploads";
import { audit } from "@/lib/audit";
import { isActiveSponsor } from "@/lib/student-trees";
import { discardPhoto, isUniqueViolation } from "@/lib/watering-service";

/**
 * Photo mensuelle + hauteur mesurée : une seule par arbre et par mois
 * (mois local, fuseau settings.timezone ; index unique en base).
 * Le scan n'est pas exigé, mais il faut être parrain actif de l'arbre.
 */

export type MonthlyPhotoError =
  | "invalid"
  | "height"
  | "photo_missing"
  | "photo_too_large"
  | "photo_bad_type"
  | "not_sponsor"
  | "dead"
  | "already"
  | "error";

export type MonthlyPhotoResult = { ok: true; month: string } | { ok: false; error: MonthlyPhotoError };

const Schema = z.object({
  treeId: z.coerce.number().int().positive(),
  heightCm: z.coerce.number().min(10).max(1500),
});

export async function currentMonthKey(now = new Date()): Promise<string> {
  const s = await getSettings();
  return localMonthKey(now, s.timezone);
}

export async function recordMonthlyPhoto(
  student: Pick<Student, "id">,
  input: { treeId: unknown; heightCm: unknown; photo: File | null },
  now = new Date(),
): Promise<MonthlyPhotoResult> {
  const idOk = z.coerce.number().int().positive().safeParse(input.treeId);
  if (!idOk.success) return { ok: false, error: "invalid" };
  const parsed = Schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "height" };
  const { treeId, heightCm } = parsed.data;
  if (!input.photo || input.photo.size === 0) return { ok: false, error: "photo_missing" };

  if (!(await isActiveSponsor(student.id, treeId))) return { ok: false, error: "not_sponsor" };
  const [tree] = await db
    .select({ status: schema.trees.status })
    .from(schema.trees)
    .where(eq(schema.trees.id, treeId))
    .limit(1);
  if (!tree) return { ok: false, error: "not_sponsor" };
  if (tree.status !== "alive") return { ok: false, error: "dead" };

  const month = await currentMonthKey(now);
  const [exists] = await db
    .select({ id: schema.monthlyPhotos.id })
    .from(schema.monthlyPhotos)
    .where(and(eq(schema.monthlyPhotos.treeId, treeId), eq(schema.monthlyPhotos.month, month)))
    .limit(1);
  if (exists) return { ok: false, error: "already" };

  let photo: string;
  try {
    photo = await savePhoto(input.photo, "monthly");
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return { ok: false, error: m === "photo_too_large" || m === "photo_bad_type" ? m : "error" };
  }

  let id: number;
  try {
    const [row] = await db
      .insert(schema.monthlyPhotos)
      .values({ treeId, studentId: student.id, month, heightCm, photo })
      .returning({ id: schema.monthlyPhotos.id });
    id = row.id;
  } catch (e) {
    await discardPhoto(photo);
    // Deux envois en même temps : l'index unique (arbre, mois) tranche.
    if (isUniqueViolation(e)) return { ok: false, error: "already" };
    throw e;
  }

  await audit({ kind: "student", id: student.id }, "monthly_photo_create", "monthly_photo", id, {
    treeId,
    month,
    heightCm,
  });
  return { ok: true, month };
}
