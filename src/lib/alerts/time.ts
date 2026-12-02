/**
 * Outils de date dans le fuseau local (settings.timezone), sans dépendance.
 * Fonctions pures : testables et utilisables hors Next.
 */
import { localHour } from "@/lib/domain/watering";

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number };

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Date et heure locales décomposées (weekday : 1 = lundi … 7 = dimanche). */
export function localParts(date: Date, timezone: string): Parts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    second: Number(get("second")),
    weekday: WEEKDAYS[get("weekday")] ?? 1,
  };
}

/** Minuit (heure locale) du jour de `date`, en instant UTC. */
export function localMidnight(date: Date, timezone: string): Date {
  const p = localParts(date, timezone);
  // Décalage du fuseau à cet instant (ms) : heure locale « vue comme UTC » − instant réel
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offset = asUtc - Math.floor(date.getTime() / 1000) * 1000;
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - offset);
}

/** Semaine ISO « AAAA-Www » de la date locale. */
export function isoWeekKey(date: Date, timezone: string): string {
  const p = localParts(date, timezone);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day));
  // Jeudi de la même semaine ISO : son année est l'année ISO
  d.setUTCDate(d.getUTCDate() + 4 - p.weekday);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Heures calmes : aucun message aux collégiens entre start et end (heure locale).
 * Gère le passage de minuit (ex. 21 h → 7 h). start = end : pas d'heures calmes.
 */
export function isQuietHour(date: Date, s: { quietHoursStart: number; quietHoursEnd: number; timezone: string }): boolean {
  const { quietHoursStart: start, quietHoursEnd: end } = s;
  if (start === end) return false;
  const h = localHour(date, s.timezone);
  return start > end ? h >= start || h < end : h >= start && h < end;
}
