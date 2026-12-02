"use server";

/**
 * Arrosage enregistré par un membre de l'équipe (vacances scolaires).
 * Mêmes règles que pour un parrain : canWater() via getTreeState(), heure serveur.
 * Utilisé par <StaffWateringForm /> (intégré dans la fiche arbre).
 */
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { getTreeState } from "@/lib/trees";
import { getLang } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/core";
import { getSettings } from "@/lib/settings";
import { str } from "@/lib/people/server";
import type { ActionResult } from "@/lib/people/types";

const Input = z.object({
  treeId: z.coerce.number().int().positive().max(2_147_483_647),
  liters: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .pipe(z.number().min(0.1).max(500).nullable()),
});

export async function staffWateringAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("team");
  const p = Input.safeParse({ treeId: str(form, "treeId"), liters: str(form, "liters") });
  if (!p.success) return { ok: false, error: "errInvalid" };

  const tree = await getTreeState(p.data.treeId);
  if (!tree || !canAccessSchool(u, tree.schoolId)) return { ok: false, error: "errNotFound" };
  if (tree.status !== "alive") return { ok: false, error: "errTreeDead" };
  if (!tree.canWaterNow) {
    const [lang, s] = await Promise.all([getLang(), getSettings()]);
    const date = tree.nextAllowedAt ? formatDate(tree.nextAllowedAt, lang, true, s.timezone) : "?";
    return { ok: false, error: "errTooSoon", vars: { date } };
  }

  const now = new Date(); // heure serveur
  const liters = p.data.liters ?? tree.waterLiters;
  const [row] = await db
    .insert(schema.waterings)
    .values({ treeId: tree.id, staffId: u.id, liters, wateredAt: now, receivedAt: now, offline: false })
    .returning({ id: schema.waterings.id });
  await audit({ kind: "staff", id: u.id }, "create", "watering", row.id, { treeId: tree.id, liters, by: "staff" });
  refresh();
  return { ok: true, msg: "staffWaterDone" };
}
