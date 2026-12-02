import { createHash, timingSafeEqual } from "node:crypto";
import { runAlerts } from "@/lib/alerts/engine";
import { runMaintenance } from "@/lib/maintenance";

/**
 * Déclenchement du moteur d'alertes par le cron (toutes les 10 minutes) :
 *   POST /api/cron/alerts   avec   Authorization: Bearer <CRON_SECRET>
 * 401 si le secret est absent, vide côté serveur ou incorrect.
 * 200 si l'exécution s'est bien passée (ou si une autre tournait déjà), 500 sinon.
 */
export const dynamic = "force-dynamic";

/** Comparaison à temps constant (les empreintes ont toujours la même longueur). */
function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const expected = process.env.CRON_SECRET?.trim() ?? "";
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // Un secret vide côté serveur désactive l'endpoint (jamais « ouvert à tous »)
  if (expected.length < 16 || !given || !sameSecret(given, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const report = await runAlerts(new Date());
  await runMaintenance();
  return Response.json(report, { status: report.ok ? 200 : 500 });
}
