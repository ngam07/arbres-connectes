import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettings } from "@/lib/settings";
import { health, nextDueAt, canWater, type TreeHealth } from "@/lib/domain/watering";
import type { AppSettings } from "@/lib/domain/settings-defaults";
import { treeCode } from "@/lib/utils";

export type TreeState = {
  id: number;
  code: string;
  schoolId: number;
  speciesId: number;
  speciesFr: string;
  speciesAr: string;
  status: "alive" | "dead" | "replaced";
  plantedAt: Date;
  waterLiters: number;
  intervalDaysHot: number;
  intervalDaysCool: number;
  lastWateredAt: Date | null;
  nextDueAt: Date;
  health: TreeHealth;
  canWaterNow: boolean;
  nextAllowedAt: Date | null;
  sponsorCount: number;
  lastHeightCm: number | null;
  co2KgPerYear: number;
};

/**
 * État calculé de chaque arbre (source unique pour la console, l'application,
 * le site public et le moteur d'alertes).
 */
export async function getTreeStates(where?: SQL, settings?: AppSettings): Promise<TreeState[]> {
  const s = settings ?? (await getSettings());
  const now = new Date();
  const rows = await db
    .select({
      id: schema.trees.id,
      schoolId: schema.trees.schoolId,
      speciesId: schema.trees.speciesId,
      speciesFr: schema.species.nameFr,
      speciesAr: schema.species.nameAr,
      co2KgPerYear: schema.species.co2KgPerYear,
      status: schema.trees.status,
      plantedAt: schema.trees.plantedAt,
      waterLiters: schema.trees.waterLiters,
      intervalDaysHot: schema.trees.intervalDaysHot,
      intervalDaysCool: schema.trees.intervalDaysCool,
      lastWateredAt: sql<Date | null>`(select max(w.watered_at) from waterings w where w.tree_id = ${schema.trees.id})`,
      // Parrains actifs : parrainage en cours ET compte collégien actif
      sponsorCount: sql<number>`(select count(*)::int from sponsorships sp join students st on st.id = sp.student_id where sp.tree_id = ${schema.trees.id} and st.active and sp.starts_at <= now() and (sp.ends_at is null or sp.ends_at > now()))`,
      lastHeightCm: sql<number | null>`(select mp.height_cm from monthly_photos mp where mp.tree_id = ${schema.trees.id} order by mp.month desc limit 1)`,
    })
    .from(schema.trees)
    .innerJoin(schema.species, eq(schema.species.id, schema.trees.speciesId))
    .where(where)
    .orderBy(schema.trees.id);

  return rows.map((r) => {
    const last = r.lastWateredAt ? new Date(r.lastWateredAt) : null;
    const input = { ...r, lastWateredAt: last };
    const cw = canWater(input, now, s);
    return {
      ...r,
      code: treeCode(r.id),
      lastWateredAt: last,
      nextDueAt: nextDueAt(input, s),
      health: health(input, now, s),
      canWaterNow: cw.ok,
      nextAllowedAt: !cw.ok && cw.reason === "too_soon" ? cw.nextAllowedAt : null,
    };
  });
}

export async function getTreeState(treeId: number): Promise<TreeState | null> {
  const [t] = await getTreeStates(eq(schema.trees.id, treeId));
  return t ?? null;
}

/** Parrains actifs d'un arbre (permanents + temporaires en cours). */
export function activeSponsorshipWhere(treeId: number) {
  return and(
    eq(schema.sponsorships.treeId, treeId),
    sql`${schema.sponsorships.startsAt} <= now()`,
    sql`(${schema.sponsorships.endsAt} is null or ${schema.sponsorships.endsAt} > now())`,
  );
}
