/**
 * Validation stricte du formulaire des paramètres (pure, testée).
 * Chaque champ de AppSettings est vérifié avec des bornes raisonnables.
 */
import { z } from "zod";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import type { PeopleKey } from "@/lib/i18n/dict/admin-people";
import { normalizeWhatsapp } from "@/lib/utils";
import { isValidTimeZone, splitList } from "./pure";

export type FieldError = { key: PeopleKey; vars?: Record<string, string | number> };
export type SettingsParse = { ok: true; value: AppSettings } | { ok: false; fields: Record<string, FieldError> };

/** Bornes des champs numériques : [min, max]. Toutes les valeurs sont entières. */
export const SETTING_BOUNDS = {
  earlyWindowHours: [0, 72],
  lateAfterHours: [1, 336],
  criticalAfterHours: [2, 720],
  photoReminderDay: [1, 28],
  photoRelaunchDay: [1, 28],
  photoAdminDay: [1, 28],
  deliveryFailThreshold: [1, 20],
  maxMessagesPerDay: [1, 50],
  quietHoursStart: [0, 23],
  quietHoursEnd: [0, 23],
  offlineMaxAgeHours: [1, 168],
  scoreOnTime: [0, 100],
  scoreLate: [0, 100],
  scoreVeryLate: [0, 100],
  scoreMonthlyPhoto: [0, 100],
} as const satisfies Partial<Record<keyof AppSettings, readonly [number, number]>>;

export type NumericSettingKey = keyof typeof SETTING_BOUNDS;
export const NUMERIC_KEYS = Object.keys(SETTING_BOUNDS) as NumericSettingKey[];

const MAX_PHONES = 10;
const MAX_EMAILS = 20;

type Raw = {
  get(name: string): FormDataEntryValue | null;
  getAll(name: string): FormDataEntryValue[];
};

export function parseSettingsForm(form: Raw): SettingsParse {
  const fields: Record<string, FieldError> = {};
  const num: Partial<Record<NumericSettingKey, number>> = {};

  for (const key of NUMERIC_KEYS) {
    const [min, max] = SETTING_BOUNDS[key];
    const r = z.coerce.number().int().min(min).max(max).safeParse(String(form.get(key) ?? "").trim() || "x");
    if (r.success) num[key] = r.data;
    else fields[key] = { key: "errRange", vars: { min, max } };
  }

  const monthsRaw = form.getAll("hotSeasonMonths").map((v) => String(v));
  const months = z.array(z.coerce.number().int().min(1).max(12)).max(12).safeParse(monthsRaw);
  if (!months.success) fields.hotSeasonMonths = { key: "errInvalid" };

  const timezone = String(form.get("timezone") ?? "").trim();
  if (!isValidTimeZone(timezone) || timezone.length > 60) fields.timezone = { key: "errTimezone" };

  // Numéros WhatsApp supplémentaires (normalisés)
  const phones: string[] = [];
  const phoneList = splitList(String(form.get("adminWhatsapps") ?? ""));
  if (phoneList.length > MAX_PHONES) fields.adminWhatsapps = { key: "errTooMany", vars: { max: MAX_PHONES } };
  for (const p of phoneList) {
    const n = normalizeWhatsapp(p);
    if (!n) {
      fields.adminWhatsapps = { key: "errPhoneList", vars: { value: p.slice(0, 30) } };
      break;
    }
    if (!phones.includes(n)) phones.push(n);
  }

  const emails: string[] = [];
  const emailList = splitList(String(form.get("weeklySummaryEmails") ?? ""));
  if (emailList.length > MAX_EMAILS) fields.weeklySummaryEmails = { key: "errTooMany", vars: { max: MAX_EMAILS } };
  for (const e of emailList) {
    const r = z.string().email().max(200).safeParse(e);
    if (!r.success) {
      fields.weeklySummaryEmails = { key: "errEmailList", vars: { value: e.slice(0, 60) } };
      break;
    }
    emails.push(r.data.toLowerCase());
  }

  // Règles croisées
  if (num.lateAfterHours !== undefined && num.criticalAfterHours !== undefined) {
    if (num.criticalAfterHours <= num.lateAfterHours) fields.criticalAfterHours = { key: "errCriticalAfterLate" };
  }
  const { photoReminderDay: a, photoRelaunchDay: b, photoAdminDay: c } = num;
  if (a !== undefined && b !== undefined && c !== undefined && !(a < b && b < c)) {
    fields.photoRelaunchDay = { key: "errPhotoDays" };
  }
  // Le score doit récompenser la régularité : à temps > en retard ≥ très en retard
  const { scoreOnTime: on, scoreLate: lt, scoreVeryLate: vl } = num;
  if (on !== undefined && lt !== undefined && vl !== undefined && !(on > lt && lt >= vl)) {
    fields.scoreLate = { key: "errScoreOrder" };
  }

  if (Object.keys(fields).length || !months.success) return { ok: false, fields };

  const value: AppSettings = {
    hotSeasonMonths: [...new Set(months.data)].sort((x, y) => x - y),
    earlyWindowHours: num.earlyWindowHours!,
    lateAfterHours: num.lateAfterHours!,
    criticalAfterHours: num.criticalAfterHours!,
    photoReminderDay: num.photoReminderDay!,
    photoRelaunchDay: num.photoRelaunchDay!,
    photoAdminDay: num.photoAdminDay!,
    deliveryFailThreshold: num.deliveryFailThreshold!,
    maxMessagesPerDay: num.maxMessagesPerDay!,
    quietHoursStart: num.quietHoursStart!,
    quietHoursEnd: num.quietHoursEnd!,
    timezone,
    offlineMaxAgeHours: num.offlineMaxAgeHours!,
    adminWhatsapps: phones,
    weeklySummaryEmails: emails,
    scoreOnTime: num.scoreOnTime!,
    scoreLate: num.scoreLate!,
    scoreVeryLate: num.scoreVeryLate!,
    scoreMonthlyPhoto: num.scoreMonthlyPhoto!,
  };
  return { ok: true, value };
}

/** Clés dont la valeur a changé (comparaison JSON). */
export function changedKeys(before: AppSettings, after: AppSettings): (keyof AppSettings)[] {
  return (Object.keys(after) as (keyof AppSettings)[]).filter(
    (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  );
}
