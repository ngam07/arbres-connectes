import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { activeSponsorshipWhere } from "@/lib/trees";
import { publicName } from "@/lib/utils";

/**
 * Requêtes de l'application des collégiens (PWA).
 * L'état d'un arbre vient TOUJOURS de getTreeStates() ; ici on ne fait que
 * lire les parrainages, l'historique et les photos.
 */

type Executor = Pick<typeof db, "select">;

/** Parrainages ACTIFS du collégien (permanents + temporaires en cours). */
export async function activeSponsorshipsOf(studentId: number): Promise<{ treeId: number; temporary: boolean }[]> {
  const rows = await db
    .select({ treeId: schema.sponsorships.treeId, temporary: schema.sponsorships.temporary })
    .from(schema.sponsorships)
    .where(
      and(
        eq(schema.sponsorships.studentId, studentId),
        sql`${schema.sponsorships.startsAt} <= now()`,
        sql`(${schema.sponsorships.endsAt} is null or ${schema.sponsorships.endsAt} > now())`,
      ),
    );
  // Un arbre parrainé deux fois (permanent + temporaire) n'apparaît qu'une fois ; permanent prioritaire.
  const byTree = new Map<number, boolean>();
  for (const r of rows) byTree.set(r.treeId, (byTree.get(r.treeId) ?? true) && r.temporary);
  return [...byTree].map(([treeId, temporary]) => ({ treeId, temporary })).sort((a, b) => a.treeId - b.treeId);
}

/** Arbres que le collégien parraine ACTIVEMENT. */
export async function activeTreeIdsForStudent(studentId: number): Promise<number[]> {
  const rows = await db
    .selectDistinct({ treeId: schema.sponsorships.treeId })
    .from(schema.sponsorships)
    .where(
      and(
        eq(schema.sponsorships.studentId, studentId),
        sql`${schema.sponsorships.startsAt} <= now()`,
        sql`(${schema.sponsorships.endsAt} is null or ${schema.sponsorships.endsAt} > now())`,
      ),
    );
  return rows.map((r) => r.treeId).sort((a, b) => a - b);
}

/** Vrai si le collégien est parrain actif de cet arbre. */
export async function isActiveSponsor(studentId: number, treeId: number, ex: Executor = db): Promise<boolean> {
  const rows = await ex
    .select({ id: schema.sponsorships.id })
    .from(schema.sponsorships)
    .where(and(activeSponsorshipWhere(treeId), eq(schema.sponsorships.studentId, studentId)))
    .limit(1);
  return rows.length > 0;
}

/** Dernier arrosage : quand, et par qui (prénom + initiale ; null = membre de l'équipe). */
export type LastWatering = { at: Date; by: string | null };

export async function lastWaterings(treeIds: number[]): Promise<Map<number, LastWatering>> {
  const map = new Map<number, LastWatering>();
  if (!treeIds.length) return map;
  const rows = await db
    .selectDistinctOn([schema.waterings.treeId], {
      treeId: schema.waterings.treeId,
      at: schema.waterings.wateredAt,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
    })
    .from(schema.waterings)
    .leftJoin(schema.students, eq(schema.students.id, schema.waterings.studentId))
    .where(inArray(schema.waterings.treeId, treeIds))
    .orderBy(schema.waterings.treeId, desc(schema.waterings.wateredAt));
  for (const r of rows) {
    map.set(r.treeId, { at: r.at, by: r.firstName ? publicName(r.firstName, r.lastName) : null });
  }
  return map;
}

/** Historique court des arrosages d'un arbre. */
export async function wateringHistory(treeId: number, limit = 8) {
  const rows = await db
    .select({
      id: schema.waterings.id,
      at: schema.waterings.wateredAt,
      liters: schema.waterings.liters,
      offline: schema.waterings.offline,
      photo: schema.waterings.photo,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
    })
    .from(schema.waterings)
    .leftJoin(schema.students, eq(schema.students.id, schema.waterings.studentId))
    .where(eq(schema.waterings.treeId, treeId))
    .orderBy(desc(schema.waterings.wateredAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    liters: r.liters,
    offline: r.offline,
    photo: r.photo,
    by: r.firstName ? publicName(r.firstName, r.lastName) : null,
  }));
}

/** Photos mensuelles (et hauteurs) d'un arbre, de la plus ancienne à la plus récente. */
export async function monthlyPhotosOf(treeId: number) {
  return db
    .select({
      id: schema.monthlyPhotos.id,
      month: schema.monthlyPhotos.month,
      heightCm: schema.monthlyPhotos.heightCm,
      photo: schema.monthlyPhotos.photo,
    })
    .from(schema.monthlyPhotos)
    .where(eq(schema.monthlyPhotos.treeId, treeId))
    .orderBy(asc(schema.monthlyPhotos.month));
}

/** Arbres (parmi ceux donnés) qui ont déjà leur photo pour ce mois. */
export async function treesWithPhotoForMonth(treeIds: number[], month: string): Promise<Set<number>> {
  if (!treeIds.length) return new Set();
  const rows = await db
    .select({ treeId: schema.monthlyPhotos.treeId })
    .from(schema.monthlyPhotos)
    .where(and(inArray(schema.monthlyPhotos.treeId, treeIds), eq(schema.monthlyPhotos.month, month)));
  return new Set(rows.map((r) => r.treeId));
}

/** Noms des collèges (FR/AR) par identifiant. */
export async function schoolNames(ids: number[]) {
  const map = new Map<number, { nameFr: string; nameAr: string }>();
  if (!ids.length) return map;
  const rows = await db
    .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr })
    .from(schema.schools)
    .where(inArray(schema.schools.id, [...new Set(ids)]));
  for (const r of rows) map.set(r.id, { nameFr: r.nameFr, nameAr: r.nameAr });
  return map;
}

/** Arbre trouvé par le jeton secret de son QR code. */
export async function treeIdByToken(token: string): Promise<number | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(token)) return null;
  const [t] = await db
    .select({ id: schema.trees.id })
    .from(schema.trees)
    .where(eq(schema.trees.qrToken, token))
    .limit(1);
  return t?.id ?? null;
}
