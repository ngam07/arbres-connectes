/**
 * Score des parrains — fonctions pures, sans base de données, testées.
 *
 * Le score récompense la RÉGULARITÉ, pas la quantité d'eau :
 *   - un arrosage est « à temps » si, au moment où il a lieu, l'arbre n'était pas encore en retard
 *     (même règle que la couleur verte : retard < lateAfterHours) ;
 *   - « en retard » si l'arbre était orange, « très en retard » s'il était rouge ;
 *   - chaque photo du mois rapporte aussi des points.
 * Les points de chaque cas se règlent dans la console (paramètres).
 * Le retard est calculé avec les règles de `watering.ts` (source unique), à partir de
 * l'arrosage précédent de l'arbre, quel qu'en soit l'auteur.
 */
import type { AppSettings } from "./settings-defaults";
import { lateHours, type TreeWateringInput } from "./watering";

export type Punctuality = "on_time" | "late" | "very_late";

export type ScoreSettings = Pick<
  AppSettings,
  | "hotSeasonMonths"
  | "timezone"
  | "lateAfterHours"
  | "criticalAfterHours"
  | "scoreOnTime"
  | "scoreLate"
  | "scoreVeryLate"
  | "scoreMonthlyPhoto"
>;

/** Ponctualité d'un arrosage fait à `at`, l'arrosage précédent de l'arbre datant de `prevAt` (ou jamais). */
export function wateringPunctuality(
  tree: Pick<TreeWateringInput, "plantedAt" | "intervalDaysHot" | "intervalDaysCool">,
  prevAt: Date | null,
  at: Date,
  s: ScoreSettings,
): Punctuality {
  const input: TreeWateringInput = { ...tree, status: "alive", lastWateredAt: prevAt };
  const late = lateHours(input, at, s as AppSettings);
  if (late >= s.criticalAfterHours) return "very_late";
  if (late >= s.lateAfterHours) return "late";
  return "on_time";
}

export function pointsFor(p: Punctuality, s: ScoreSettings): number {
  return p === "on_time" ? s.scoreOnTime : p === "late" ? s.scoreLate : s.scoreVeryLate;
}

export type ScoreTotals = {
  waterings: number;
  onTime: number;
  late: number;
  veryLate: number;
  photos: number;
  points: number;
  /** Part des arrosages à temps, de 0 à 100 (0 s'il n'y a aucun arrosage). */
  regularity: number;
};

export function emptyTotals(): ScoreTotals {
  return { waterings: 0, onTime: 0, late: 0, veryLate: 0, photos: 0, points: 0, regularity: 0 };
}

/** Ajoute un arrosage au total (modifie et renvoie `t`). */
export function addWatering(t: ScoreTotals, p: Punctuality, s: ScoreSettings): ScoreTotals {
  t.waterings += 1;
  if (p === "on_time") t.onTime += 1;
  else if (p === "late") t.late += 1;
  else t.veryLate += 1;
  t.points += pointsFor(p, s);
  t.regularity = Math.round((t.onTime / t.waterings) * 100);
  return t;
}

export function addPhoto(t: ScoreTotals, s: ScoreSettings): ScoreTotals {
  t.photos += 1;
  t.points += s.scoreMonthlyPhoto;
  return t;
}

/**
 * Classement : plus de points d'abord, puis meilleure régularité, puis plus d'arrosages.
 * Les ex æquo partagent le même rang (1, 2, 2, 4…).
 */
export function rankScores<T extends { totals: ScoreTotals }>(rows: T[]): (T & { rank: number })[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.totals.points - a.totals.points ||
      b.totals.regularity - a.totals.regularity ||
      b.totals.waterings - a.totals.waterings,
  );
  let rank = 0;
  return sorted.map((r, i) => {
    const prev = sorted[i - 1];
    const same =
      prev &&
      prev.totals.points === r.totals.points &&
      prev.totals.regularity === r.totals.regularity &&
      prev.totals.waterings === r.totals.waterings;
    if (!same) rank = i + 1;
    return { ...r, rank };
  });
}
