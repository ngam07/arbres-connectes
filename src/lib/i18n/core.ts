/**
 * Noyau i18n (utilisable côté serveur ET client).
 * Chaque dictionnaire DOIT fournir exactement les mêmes clés en français et en arabe :
 * `defineDict` le vérifie à la compilation.
 */
export type Lang = "fr" | "ar";
export const LANGS: Lang[] = ["fr", "ar"];
export const DEFAULT_LANG: Lang = "fr";

export const dirOf = (lang: Lang) => (lang === "ar" ? "rtl" : "ltr");

type Messages = Record<string, string>;

/** Déclare un dictionnaire bilingue : l'arabe doit avoir les mêmes clés que le français. */
export function defineDict<const F extends Messages>(d: { fr: F; ar: { [K in keyof F]: string } }) {
  return d as { fr: F; ar: { [K in keyof F]: string } };
}

export type Dict<F extends Messages> = { fr: F; ar: { [K in keyof F]: string } };

/** Remplace {nom} par la valeur correspondante. */
export function format(template: string, vars?: Record<string, string | number>) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function translator<F extends Messages>(dict: Dict<F>, lang: Lang) {
  const m = dict[lang] as Record<string, string>;
  const fallback = dict.fr as Record<string, string>;
  return (key: keyof F & string, vars?: Record<string, string | number>) =>
    format(m[key] ?? fallback[key] ?? key, vars);
}

/** Choisit le libellé selon la langue (colonnes nameFr / nameAr). */
export function pick(lang: Lang, fr: string, ar: string) {
  return lang === "ar" ? ar || fr : fr || ar;
}

const LOCALE: Record<Lang, string> = { fr: "fr-FR", ar: "ar-MR" };

export function formatDate(d: Date | string, lang: Lang, withTime = false, timeZone = "Africa/Nouakchott") {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    numberingSystem: "latn",
  }).format(date);
}

export function formatNumber(n: number, lang: Lang, digits = 0) {
  // Même format dans les deux langues (espace pour les milliers, virgule décimale) :
  // en arabe, « 1.046 » se lirait comme un peu plus de 1.
  void lang;
  return new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: digits,
    numberingSystem: "latn",
  }).format(n);
}
