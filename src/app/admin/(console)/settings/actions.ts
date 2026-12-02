"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { getSettings, setSetting } from "@/lib/settings";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import { changedKeys, parseSettingsForm } from "@/lib/people/settings-form";
import type { ActionResult } from "@/lib/people/types";

/** Enregistre les paramètres (validation stricte) et journalise chaque valeur modifiée. */
export async function saveSettingsAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("admin");
  const parsed = parseSettingsForm(form);
  if (!parsed.ok) return { ok: false, error: "errInvalid", fields: parsed.fields };

  const before = await getSettings();
  const keys = changedKeys(before, parsed.value);
  if (!keys.length) return { ok: true, msg: "noChange" };

  for (const k of keys) {
    await setSetting(k, parsed.value[k] as AppSettings[typeof k]);
  }
  const diff: Record<string, unknown> = {};
  for (const k of keys) diff[k] = { from: before[k], to: parsed.value[k] };
  await audit({ kind: "staff", id: u.id }, "update", "settings", null, diff);
  refresh();
  return { ok: true, msg: "settingsSaved" };
}
