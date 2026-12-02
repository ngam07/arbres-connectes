import "server-only";
import { lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";

export { clientIp } from "@/lib/request";

/**
 * Compteur à fenêtre fixe en base, atomique (un seul UPSERT).
 * Retourne false si la limite est dépassée.
 * Ex. : rateLimit(`login:${ip}`, 20, 15 * 60) → 20 essais par 15 minutes.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const rows = await db
    .insert(schema.rateLimits)
    .values({ key: key.slice(0, 120), count: 1, windowStart: new Date() })
    .onConflictDoUpdate({
      target: schema.rateLimits.key,
      set: {
        count: sql`CASE WHEN ${schema.rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) THEN 1 ELSE ${schema.rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${schema.rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds}) THEN now() ELSE ${schema.rateLimits.windowStart} END`,
      },
    })
    .returning({ count: schema.rateLimits.count });
  return (rows[0]?.count ?? 0) <= max;
}

/** Purge des compteurs anciens (appelée par le cron). */
export async function purgeRateLimits() {
  await db.delete(schema.rateLimits).where(lt(schema.rateLimits.windowStart, new Date(Date.now() - 86_400_000)));
}
