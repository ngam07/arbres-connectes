import type { Lang } from "@/lib/i18n/core";
import { formatDate } from "@/lib/i18n/core";
import type { AppKey } from "@/lib/i18n/dict/app";

type T = (key: AppKey, vars?: Record<string, string | number>) => string;

/** Isole un nom latin dans une phrase arabe (sinon « Aminata B. » s'affiche « .Aminata B »). */
export const bidi = (s: string) => `\u2068${s}\u2069`;

/** Jour local « AAAA-MM-JJ » dans le fuseau donné. */
function dayKey(d: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Heure lisible par un collégien : « 9 h », « 9 h 05 » (FR) ; « 9:05 » (AR). */
export function timeText(d: Date, lang: Lang, tz: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  if (lang === "ar") return `${h}:${m}`;
  return m === "00" ? `${h} h` : `${h} h ${m}`;
}

/** « aujourd'hui à 9 h », « hier à 17 h 30 », « demain à 8 h », sinon « le 3 déc. 2026 à 9 h ». */
export function whenText(t: T, date: Date | string, now: Date, lang: Lang, tz: string) {
  const d = typeof date === "string" ? new Date(date) : date;
  const time = timeText(d, lang, tz);
  const k = dayKey(d, tz);
  const DAY = 86_400_000;
  if (k === dayKey(now, tz)) return t("todayAt", { time });
  if (k === dayKey(new Date(now.getTime() - DAY), tz)) return t("yesterdayAt", { time });
  if (k === dayKey(new Date(now.getTime() + DAY), tz)) return t("tomorrowAt", { time });
  return t("dateAt", { date: formatDate(d, lang, false, tz), time });
}

/** Classe Tailwind de la couleur d'état (identique partout). */
export const HEALTH_BG = {
  green: "bg-health-green",
  orange: "bg-health-orange",
  red: "bg-health-red",
  dead: "bg-health-dead",
} as const;

export const HEALTH_KEY = {
  green: "healthGreen",
  orange: "healthOrange",
  red: "healthRed",
  dead: "healthDead",
} as const;
