import "server-only";
import { and, asc, eq, inArray, isNotNull, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import {
  addPhoto, addWatering, emptyTotals, rankScores, wateringPunctuality, type ScoreTotals,
} from "@/lib/domain/score";

export type StudentScore = {
  studentId: number;
  schoolId: number;
  firstName: string;
  lastName: string;
  active: boolean;
  totals: ScoreTotals;
  rank: number;
};

/**
 * Score et rang de chaque collégien ACTIF des collèges demandés (classement commun à ces collèges).
 * `schoolIds` : null = tous les collèges, [] = aucun.
 * La ponctualité de chaque arrosage est calculée par rapport à l'arrosage précédent
 * du même arbre (collégien OU équipe), avec les règles de `domain/watering.ts`.
 * Points : voir `domain/score.ts` (régularité, pas quantité d'eau).
 */
export async function getStudentScores(schoolIds: number[] | null, s: AppSettings): Promise<StudentScore[]> {
  if (schoolIds && schoolIds.length === 0) return [];
  const studentWhere: SQL | undefined = and(
    eq(schema.students.active, true),
    schoolIds ? inArray(schema.students.schoolId, schoolIds) : undefined,
  );

  const students = await db
    .select({
      id: schema.students.id,
      schoolId: schema.students.schoolId,
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      active: schema.students.active,
    })
    .from(schema.students)
    .where(studentWhere);
  if (!students.length) return [];

  const totals = new Map<number, ScoreTotals>(students.map((x) => [x.id, emptyTotals()]));

  // Tous les arrosages des arbres des collèges concernés, dans l'ordre de chaque arbre :
  // il faut aussi ceux de l'équipe et des autres parrains pour connaître l'arrosage précédent.
  const treeWhere = schoolIds ? inArray(schema.trees.schoolId, schoolIds) : undefined;
  const rows = await db
    .select({
      treeId: schema.waterings.treeId,
      studentId: schema.waterings.studentId,
      at: schema.waterings.wateredAt,
      receivedAt: schema.waterings.receivedAt,
      offline: schema.waterings.offline,
      plantedAt: schema.trees.plantedAt,
      hot: schema.trees.intervalDaysHot,
      cool: schema.trees.intervalDaysCool,
    })
    .from(schema.waterings)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.waterings.treeId))
    .where(treeWhere)
    .orderBy(asc(schema.waterings.treeId), asc(schema.waterings.wateredAt), asc(schema.waterings.id));

  let prevTree = -1;
  let prevAt: Date | null = null;
  for (const r of rows) {
    if (r.treeId !== prevTree) {
      prevTree = r.treeId;
      prevAt = null;
    }
    const t = r.studentId != null ? totals.get(r.studentId) : undefined;
    if (t) {
      // Un arrosage envoyé hors-ligne garde son heure pour l'arbre, mais ses points sont comptés
      // à l'heure de réception : antidater un envoi ne fait pas gagner de points.
      const scoredAt = r.offline ? r.receivedAt : r.at;
      const p = wateringPunctuality({ plantedAt: r.plantedAt, intervalDaysHot: r.hot, intervalDaysCool: r.cool }, prevAt, scoredAt, s);
      addWatering(t, p, s);
    }
    prevAt = r.at;
  }

  const photos = await db
    .select({ studentId: schema.monthlyPhotos.studentId })
    .from(schema.monthlyPhotos)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.monthlyPhotos.treeId))
    .where(and(isNotNull(schema.monthlyPhotos.studentId), treeWhere));
  for (const p of photos) {
    const t = p.studentId != null ? totals.get(p.studentId) : undefined;
    if (t) addPhoto(t, s);
  }

  return rankScores(
    students.map((x) => ({
      studentId: x.id,
      schoolId: x.schoolId,
      firstName: x.firstName,
      lastName: x.lastName,
      active: x.active,
      totals: totals.get(x.id)!,
    })),
  );
}

/** Score et rang d'un collégien parmi les collégiens actifs de son collège. */
export async function getMyScore(studentId: number, schoolId: number, s: AppSettings) {
  const ranked = await getStudentScores([schoolId], s);
  const me = ranked.find((x) => x.studentId === studentId);
  return me ? { totals: me.totals, rank: me.rank, of: ranked.length } : null;
}

