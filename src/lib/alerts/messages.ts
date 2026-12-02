/**
 * Rédaction des messages d'alerte : courts, bienveillants, bilingues.
 * WhatsApp : français PUIS arabe dans le même message, lien direct à la fin.
 * Push : une seule langue (celle du collégien), lien dans `url`.
 */
import { translator, type Lang } from "@/lib/i18n/core";
import { alertsDict } from "@/lib/i18n/dict/alerts";
import type { PushPayload } from "./channels/push";

const tFr = translator(alertsDict, "fr");
const tAr = translator(alertsDict, "ar");
const tOf = (lang: Lang) => (lang === "ar" ? tAr : tFr);

/** Nombre maximal de lignes dans un message groupé envoyé à un admin. */
export const ADMIN_DIGEST_MAX = 8;

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}
export const studentLink = () => `${appUrl()}/app`;
export const adminTreeLink = (treeId: number) => `${appUrl()}/admin/trees/${treeId}`;
export const adminStudentLink = (studentId: number) => `${appUrl()}/admin/students/${studentId}`;
export const adminAlertsLink = () => `${appUrl()}/admin/alerts`;

export type StudentMessageKind = "wateringDue" | "wateringLate" | "photoReminder" | "photoRelaunch";

export type TreeVars = {
  /** Prénom du collégien (jamais le nom complet ni le numéro) */
  firstName: string;
  code: string;
  schoolFr: string;
  schoolAr: string;
  /** Heures de retard (arrosage en retard) */
  hours?: number;
};

const PUSH_TITLE: Record<StudentMessageKind, "pushWateringDueTitle" | "pushWateringLateTitle" | "pushPhotoTitle"> = {
  wateringDue: "pushWateringDueTitle",
  wateringLate: "pushWateringLateTitle",
  photoReminder: "pushPhotoTitle",
  photoRelaunch: "pushPhotoTitle",
};

/** Isole un texte latin dans une phrase arabe (Unicode FIRST STRONG ISOLATE / POP DIRECTIONAL ISOLATE). */
const isolate = (x: string) => (x ? `\u2068${x}\u2069` : x);

function vars(v: TreeVars, lang: Lang) {
  return {
    // En arabe, le prénom latin est isolé (FSI…PDI) pour que la ponctuation reste du bon côté (REC-06)
    name: lang === "ar" ? isolate(v.firstName) : v.firstName,
    code: lang === "ar" ? isolate(v.code) : v.code,
    school: lang === "ar" ? v.schoolAr || v.schoolFr : v.schoolFr || v.schoolAr,
    hours: Math.max(1, Math.round(v.hours ?? 0)),
  };
}

/** Message WhatsApp bilingue destiné à un parrain. */
export function studentWhatsapp(kind: StudentMessageKind, v: TreeVars): string {
  return `${tFr(kind, vars(v, "fr"))}\n\n${tAr(kind, vars(v, "ar"))}\n\n${studentLink()}`;
}

/** Notification push destinée à un parrain, dans sa langue. */
export function studentPush(kind: StudentMessageKind, v: TreeVars, lang: Lang): PushPayload {
  const t = tOf(lang);
  return { title: t(PUSH_TITLE[kind]), body: t(kind, vars(v, lang)), url: studentLink() };
}

export type AdminLine = { fr: string; ar: string; link: string };

export function adminCriticalLine(treeId: number, v: Omit<TreeVars, "firstName">): AdminLine {
  const x = { ...v, firstName: "" };
  return {
    fr: tFr("adminCritical", vars(x, "fr")),
    ar: tAr("adminCritical", vars(x, "ar")),
    link: adminTreeLink(treeId),
  };
}

export function adminPhotoLine(treeId: number, v: Omit<TreeVars, "firstName">): AdminLine {
  const x = { ...v, firstName: "" };
  return { fr: tFr("adminPhoto", vars(x, "fr")), ar: tAr("adminPhoto", vars(x, "ar")), link: adminTreeLink(treeId) };
}

/** `name` = publicName() du collégien (prénom + initiale). */
export function adminDeliveryFailedLine(
  studentId: number,
  name: string,
  schoolFr: string,
  schoolAr: string,
  count: number,
): AdminLine {
  return {
    fr: tFr("adminDeliveryFailed", { name, school: schoolFr, count }),
    ar: tAr("adminDeliveryFailed", { name: isolate(name), school: schoolAr || schoolFr, count }),
    link: adminStudentLink(studentId),
  };
}

/**
 * Message WhatsApp groupé pour un admin : toutes les nouvelles alertes de
 * l'exécution en un seul message (évite d'inonder le téléphone).
 */
export function adminDigest(lines: AdminLine[]): string {
  const shown = lines.slice(0, ADMIN_DIGEST_MAX);
  const rest = lines.length - shown.length;
  const parts = [`*${tFr("adminHeader")} / ${tAr("adminHeader")}*`];
  for (const l of shown) parts.push(`${l.fr}\n${l.ar}\n${l.link}`);
  if (rest > 0) parts.push(`${tFr("adminMore", { n: rest })}\n${tAr("adminMore", { n: rest })}\n${adminAlertsLink()}`);
  return parts.join("\n\n");
}
