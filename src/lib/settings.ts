import "server-only";
import { db, schema } from "@/db";
import { DEFAULT_SETTINGS, type AppSettings } from "./domain/settings-defaults";

/** Lit les paramètres (valeurs en base, sinon valeurs par défaut). */
export async function getSettings(): Promise<AppSettings> {
  const rows = await db.select().from(schema.settings);
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key in DEFAULT_SETTINGS) merged[r.key] = r.value;
  }
  return merged as AppSettings;
}

export async function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  await db
    .insert(schema.settings)
    .values({ key, value: value as unknown as object, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { value: value as unknown as object, updatedAt: new Date() },
    });
}
