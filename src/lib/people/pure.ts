/**
 * Règles pures de la console « parrains » (sans base de données, testées).
 */
import { format, type Lang } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";

/**
 * Message WhatsApp qui transmet le code de connexion : toujours en français ET en arabe,
 * la langue préférée du collégien en premier.
 */
export function buildCodeMessage(lang: Lang, firstName: string, code: string, appUrl: string): string {
  const url = `${appUrl.replace(/\/+$/, "")}/app/login`;
  const vars = { name: firstName, code, url };
  const fr = format(adminPeople.fr.waCode, vars);
  const ar = format(adminPeople.ar.waCode, vars);
  return lang === "ar" ? `${ar}\n\n${fr}` : `${fr}\n\n${ar}`;
}

/** Décalage (ms) du fuseau `timeZone` par rapport à UTC à l'instant `at`. */
function tzOffsetMs(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - at.getTime();
}

/** Minuit local (dans `timeZone`) du jour « AAAA-MM-JJ », en instant UTC. null si la date est invalide. */
export function localDayStart(day: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const check = new Date(utc);
  if (check.getUTCMonth() !== Number(m[2]) - 1 || check.getUTCDate() !== Number(m[3])) return null;
  return new Date(utc - tzOffsetMs(new Date(utc), timeZone));
}

export const MAX_TEMP_DAYS = 120;

/**
 * Période d'un parrainage temporaire : du début du jour `from` à la fin du jour `to` (inclus).
 * Refusée si la fin est passée, avant le début, ou si la période dépasse 120 jours.
 */
export function temporaryPeriod(
  from: string,
  to: string,
  timeZone: string,
  now: Date,
): { startsAt: Date; endsAt: Date } | null {
  const startsAt = localDayStart(from, timeZone);
  const lastDay = localDayStart(to, timeZone);
  if (!startsAt || !lastDay) return null;
  const endsAt = new Date(lastDay.getTime() + 24 * 3_600_000);
  if (endsAt <= startsAt) return null;
  if (endsAt <= now) return null;
  if (endsAt.getTime() - startsAt.getTime() > MAX_TEMP_DAYS * 24 * 3_600_000) return null;
  return { startsAt, endsAt };
}

/** Le fuseau horaire est-il connu du moteur Intl ? */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

/** Découpe une liste saisie « un par ligne » (ou séparée par virgules), sans doublons ni vides. */
export function splitList(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\n,;]+/)) {
    const v = part.trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}
