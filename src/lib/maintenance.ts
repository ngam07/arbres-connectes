import "server-only";
import { lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { purgeExpiredSessions } from "@/lib/auth/session";
import { purgeRateLimits } from "@/lib/auth/rate-limit";

/**
 * Nettoyage périodique (audit F-12), lancé avec le moteur d'alertes :
 * sessions expirées, compteurs anti-force-brute de plus d'un jour,
 * journal des envois de plus de 12 mois (il contient des numéros de mineurs).
 */
export async function runMaintenance() {
  try {
    await purgeExpiredSessions();
    await purgeRateLimits();
    await db
      .delete(schema.deliveries)
      .where(lt(schema.deliveries.createdAt, new Date(Date.now() - 365 * 86_400_000)));
  } catch (e) {
    console.error(JSON.stringify({ src: "maintenance", level: "error", error: String(e) }));
  }
}
