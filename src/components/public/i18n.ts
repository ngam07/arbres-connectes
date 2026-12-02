import "server-only";
import { getLang } from "@/lib/i18n/server";
import { translator, formatNumber, type Lang } from "@/lib/i18n/core";
import { publicDict } from "@/lib/i18n/dict/public";
import { common } from "@/lib/i18n/dict/common";
import type { TreeHealth } from "@/lib/domain/watering";

export type PublicT = ReturnType<typeof translator<typeof publicDict.fr>>;
export type CommonT = ReturnType<typeof translator<typeof common.fr>>;

/** Langue + traducteurs du site public et des libellés communs. */
export async function getPublicT() {
  const lang = await getLang();
  return { lang, t: translator(publicDict, lang), c: translator(common, lang) };
}

export const HEALTH_ORDER: TreeHealth[] = ["green", "orange", "red", "dead"];

/** Libellé long de chaque état (même vocabulaire partout sur le site). */
export function healthLabel(t: PublicT, h: TreeHealth) {
  return {
    green: t("healthGreenLong"),
    orange: t("healthOrangeLong"),
    red: t("healthRedLong"),
    dead: t("healthDeadLong"),
  }[h];
}

/** Masse de CO₂ : en kg, ou en tonnes à partir de 10 t (une décimale). */
export function co2Value(kg: number, lang: Lang, t: PublicT) {
  return kg >= 10_000
    ? { value: formatNumber(kg / 1000, lang, 1), unit: t("unitT") }
    : { value: formatNumber(kg, lang), unit: t("unitKg") };
}

/** « nov. 2026 » / « نوفمبر 2026 » à partir de « 2026-11 », chiffres latins. */
export function monthLabel(month: string, lang: Lang, short = true) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-MR" : "fr-FR", {
    month: short ? "short" : "long",
    year: "numeric",
    timeZone: "UTC",
    numberingSystem: "latn",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}
