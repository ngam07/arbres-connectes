/**
 * Règles d'arrosage — fonctions pures, sans base de données, testées.
 *
 * Principe :
 *   prochaine échéance = dernier arrosage (ou plantation) + intervalle de la saison
 *   - avant (échéance − fenêtre anticipée) : arrosage BLOQUÉ (évite le surarrosage)
 *   - ensuite : arrosage autorisé
 *   - état : vert tant que le retard < lateAfterHours,
 *            orange ensuite, rouge au-delà de criticalAfterHours.
 */
import type { AppSettings } from "./settings-defaults";

export type TreeHealth = "green" | "orange" | "red" | "dead";

const HOUR = 3_600_000;

/** Mois (1–12) dans le fuseau local. */
export function localMonth(date: Date, timezone: string): number {
  const m = new Intl.DateTimeFormat("en-US", { timeZone: timezone, month: "numeric" }).format(date);
  return Number(m);
}

export function localHour(date: Date, timezone: string): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "numeric",
    hourCycle: "h23",
  }).format(date);
  return Number(h);
}

/** Mois « AAAA-MM » dans le fuseau local. */
export function localMonthKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")!.value;
  const m = parts.find((p) => p.type === "month")!.value;
  return `${y}-${m}`;
}

export function localDay(date: Date, timezone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, day: "numeric" }).format(date));
}

export function isHotSeason(date: Date, s: Pick<AppSettings, "hotSeasonMonths" | "timezone">): boolean {
  return s.hotSeasonMonths.includes(localMonth(date, s.timezone));
}

export type TreeWateringInput = {
  status: "alive" | "dead" | "replaced";
  plantedAt: Date;
  intervalDaysHot: number;
  intervalDaysCool: number;
  lastWateredAt: Date | null;
};

/** Intervalle (heures) applicable à partir d'une date de référence. */
export function intervalHours(tree: TreeWateringInput, ref: Date, s: AppSettings): number {
  const days = isHotSeason(ref, s) ? tree.intervalDaysHot : tree.intervalDaysCool;
  return Math.max(days, 0.25) * 24;
}

export function nextDueAt(tree: TreeWateringInput, s: AppSettings): Date {
  const base = tree.lastWateredAt ?? tree.plantedAt;
  return new Date(base.getTime() + intervalHours(tree, base, s) * HOUR);
}

/** Retard en heures (0 si pas encore à l'échéance). */
export function lateHours(tree: TreeWateringInput, now: Date, s: AppSettings): number {
  const diff = (now.getTime() - nextDueAt(tree, s).getTime()) / HOUR;
  return diff > 0 ? diff : 0;
}

export function health(tree: TreeWateringInput, now: Date, s: AppSettings): TreeHealth {
  if (tree.status !== "alive") return "dead";
  const late = lateHours(tree, now, s);
  if (late >= s.criticalAfterHours) return "red";
  if (late >= s.lateAfterHours) return "orange";
  return "green";
}

export type CanWater =
  | { ok: true }
  | { ok: false; reason: "dead" }
  | { ok: false; reason: "too_soon"; nextAllowedAt: Date };

/** Le système décide s'il faut arroser : pas d'arrosage avant la fenêtre autorisée. */
export function canWater(tree: TreeWateringInput, now: Date, s: AppSettings): CanWater {
  if (tree.status !== "alive") return { ok: false, reason: "dead" };
  // Un arbre jamais arrosé depuis sa plantation peut l'être tout de suite.
  if (!tree.lastWateredAt) return { ok: true };
  const allowedAt = new Date(nextDueAt(tree, s).getTime() - s.earlyWindowHours * HOUR);
  if (now.getTime() < allowedAt.getTime()) {
    return { ok: false, reason: "too_soon", nextAllowedAt: allowedAt };
  }
  return { ok: true };
}

/** Le moment est-il « l'heure d'arroser » (échéance atteinte) ? */
export function isDue(tree: TreeWateringInput, now: Date, s: AppSettings): boolean {
  if (tree.status !== "alive") return false;
  return now.getTime() >= nextDueAt(tree, s).getTime();
}

/**
 * Validation de l'heure d'un arrosage enregistré hors-ligne.
 * L'heure du téléphone n'est acceptée que si elle est passée et récente ;
 * sinon on retient l'heure du serveur.
 */
export function acceptedWateringTime(
  clientTime: Date | null,
  serverNow: Date,
  s: Pick<AppSettings, "offlineMaxAgeHours">,
): { at: Date; offline: boolean } {
  if (!clientTime || Number.isNaN(clientTime.getTime())) return { at: serverNow, offline: false };
  const age = (serverNow.getTime() - clientTime.getTime()) / HOUR;
  if (age < 0.05) return { at: serverNow, offline: false }; // < 3 min : temps réel
  if (age > s.offlineMaxAgeHours) return { at: serverNow, offline: true };
  return { at: clientTime, offline: true };
}

/** Âge de l'arbre en années (pour le CO₂). */
export function ageYears(plantedAt: Date, now: Date): number {
  return Math.max(0, (now.getTime() - plantedAt.getTime()) / (365.25 * 24 * HOUR));
}
