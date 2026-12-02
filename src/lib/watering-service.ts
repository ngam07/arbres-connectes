import "server-only";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { getStudent, type Student } from "@/lib/auth/dal";
import { getSettings } from "@/lib/settings";
import { acceptedWateringTime, canWater } from "@/lib/domain/watering";
import { savePhoto } from "@/lib/uploads";
import { audit } from "@/lib/audit";
import { isActiveSponsor, lastWaterings, treeIdByToken } from "@/lib/student-trees";

/**
 * Enregistrement d'un arrosage par un collégien — logique UNIQUE, utilisée par
 * l'action serveur (écran d'arrosage) et par la route /api/app/waterings (hors-ligne).
 *
 * Contrôles, dans l'ordre :
 *   session collégien → jeton QR valide → parrain actif → canWater()
 * canWater() est re-vérifié DANS une transaction qui verrouille la ligne de l'arbre
 * (SELECT … FOR UPDATE) : si deux parrains scannent en même temps, un seul arrosage passe.
 * L'heure retenue est celle du serveur (acceptedWateringTime pour le hors-ligne).
 * clientUuid (généré par le téléphone) empêche tout doublon lors des renvois.
 */

export type WaterInput = {
  token: unknown;
  liters?: unknown;
  photo?: File | null;
  clientUuid?: unknown;
  clientTime?: unknown;
};

export type LastWateringDto = { at: string; by: string | null };

export type WaterError =
  | "unauthorized"
  | "invalid"
  | "not_found"
  | "not_sponsor"
  | "dead"
  | "photo_too_large"
  | "photo_bad_type"
  | "error";

export type WaterResult =
  | { ok: true; duplicate: boolean; at: string }
  | { ok: false; error: "too_soon"; nextAllowedAt: string; last: LastWateringDto | null }
  | { ok: false; error: WaterError };

const emptyToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

const Schema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  liters: z.preprocess(emptyToNull, z.coerce.number().min(0.5).max(200).nullable()),
  clientUuid: z.preprocess(emptyToNull, z.uuid().nullable()),
  clientTime: z.preprocess(emptyToNull, z.string().max(40).nullable()),
});

/** Erreur PostgreSQL « violation d'unicité » (directe ou enveloppée par Drizzle). */
export function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/** Supprime une photo enregistrée pour rien (arrosage refusé au dernier moment). */
export async function discardPhoto(name: string | null) {
  if (!name || !/^(waterings|monthly)\/[\w.-]+\.webp$/.test(name)) return;
  const root = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./storage/uploads");
  await unlink(path.join(/*turbopackIgnore: true*/ root, name)).catch(() => {});
}

function photoError(e: unknown): WaterError {
  const m = e instanceof Error ? e.message : "";
  if (m === "photo_too_large") return "photo_too_large";
  if (m === "photo_bad_type") return "photo_bad_type";
  return "error";
}

async function tooSoon(treeId: number, nextAllowedAt: Date): Promise<WaterResult> {
  const last = (await lastWaterings([treeId])).get(treeId);
  return {
    ok: false,
    error: "too_soon",
    nextAllowedAt: nextAllowedAt.toISOString(),
    last: last ? { at: last.at.toISOString(), by: last.by } : null,
  };
}

async function findDuplicate(clientUuid: string | null, studentId: number): Promise<WaterResult | null> {
  if (!clientUuid) return null;
  const [dup] = await db
    .select({ studentId: schema.waterings.studentId, at: schema.waterings.wateredAt })
    .from(schema.waterings)
    .where(eq(schema.waterings.clientUuid, clientUuid))
    .limit(1);
  if (!dup) return null;
  return dup.studentId === studentId ? { ok: true, duplicate: true, at: dup.at.toISOString() } : { ok: false, error: "invalid" };
}

/** Dernier arrosage de l'arbre (dans la transaction, après verrou). */
async function maxWateredAt(ex: Pick<typeof db, "select">, treeId: number): Promise<Date | null> {
  const [r] = await ex
    .select({ last: sql<string | null>`max(${schema.waterings.wateredAt})` })
    .from(schema.waterings)
    .where(eq(schema.waterings.treeId, treeId));
  return r?.last ? new Date(r.last) : null;
}

/**
 * Cœur du service. Le collégien est passé explicitement (testable) ;
 * les appelants utilisent waterAsCurrentStudent().
 */
export async function recordWatering(student: Pick<Student, "id">, input: WaterInput, now = new Date()): Promise<WaterResult> {
  const parsed = Schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { token, liters, clientUuid, clientTime } = parsed.data;

  // Renvoi d'un arrosage déjà reçu (hors-ligne, réseau coupé pendant la réponse) : OK, rien de plus.
  const already = await findDuplicate(clientUuid, student.id);
  if (already) return already;

  const treeId = await treeIdByToken(token);
  if (!treeId) return { ok: false, error: "not_found" };
  if (!(await isActiveSponsor(student.id, treeId))) return { ok: false, error: "not_sponsor" };

  const s = await getSettings();
  const time = acceptedWateringTime(clientTime ? new Date(clientTime) : null, now, s);

  const [tree] = await db.select().from(schema.trees).where(eq(schema.trees.id, treeId)).limit(1);
  if (!tree) return { ok: false, error: "not_found" };

  // Pré-contrôle (évite d'enregistrer une photo pour un arrosage refusé).
  const pre = canWater({ ...tree, lastWateredAt: await maxWateredAt(db, treeId) }, time.at, s);
  if (!pre.ok) {
    if (pre.reason === "dead") return { ok: false, error: "dead" };
    // Le même arrosage a pu être enregistré entre-temps par un envoi parallèle.
    const dup = await findDuplicate(clientUuid, student.id);
    return dup ?? tooSoon(treeId, pre.nextAllowedAt);
  }

  let photo: string | null = null;
  if (input.photo && input.photo.size > 0) {
    try {
      photo = await savePhoto(input.photo, "waterings");
    } catch (e) {
      return { ok: false, error: photoError(e) };
    }
  }

  type TxResult =
    | { kind: "ok"; id: number }
    | { kind: "dead" }
    | { kind: "too_soon"; nextAllowedAt: Date }
    | { kind: "duplicate" };

  let res: TxResult;
  try {
    res = await db.transaction(async (tx): Promise<TxResult> => {
      // Verrou sur la ligne de l'arbre : les arrosages simultanés passent un par un.
      const [locked] = await tx.select().from(schema.trees).where(eq(schema.trees.id, treeId)).for("update");
      if (!locked) return { kind: "dead" };
      // Même arrosage reçu deux fois en même temps (renvoi hors-ligne) : le second est un doublon.
      if (clientUuid) {
        const [dup] = await tx
          .select({ id: schema.waterings.id })
          .from(schema.waterings)
          .where(eq(schema.waterings.clientUuid, clientUuid))
          .limit(1);
        if (dup) return { kind: "duplicate" };
      }
      const cw = canWater({ ...locked, lastWateredAt: await maxWateredAt(tx, treeId) }, time.at, s);
      if (!cw.ok) return cw.reason === "dead" ? { kind: "dead" } : { kind: "too_soon", nextAllowedAt: cw.nextAllowedAt };
      const [row] = await tx
        .insert(schema.waterings)
        .values({
          treeId,
          studentId: student.id,
          liters: liters ?? locked.waterLiters,
          photo,
          wateredAt: time.at,
          receivedAt: now,
          offline: time.offline,
          clientUuid,
        })
        .returning({ id: schema.waterings.id });
      return { kind: "ok", id: row.id };
    });
  } catch (e) {
    await discardPhoto(photo);
    // Même clientUuid reçu deux fois en même temps : le second est un doublon.
    if (clientUuid && isUniqueViolation(e)) return { ok: true, duplicate: true, at: time.at.toISOString() };
    throw e;
  }

  if (res.kind !== "ok") {
    await discardPhoto(photo);
    if (res.kind === "dead") return { ok: false, error: "dead" };
    if (res.kind === "too_soon") return tooSoon(treeId, res.nextAllowedAt);
    return { ok: true, duplicate: true, at: time.at.toISOString() };
  }

  await audit({ kind: "student", id: student.id }, "watering_create", "watering", res.id, {
    treeId,
    offline: time.offline,
    photo: Boolean(photo),
  });
  return { ok: true, duplicate: false, at: time.at.toISOString() };
}

/** Version utilisée par l'action serveur et la route : vérifie la session du collégien. */
export async function waterAsCurrentStudent(input: WaterInput): Promise<WaterResult> {
  const student = await getStudent();
  if (!student) return { ok: false, error: "unauthorized" };
  return recordWatering(student, input);
}
