/**
 * Lance une exécution du moteur d'alertes (à la main ou depuis un cron système).
 *   npm run alerts:run
 * Code de sortie : 0 si tout s'est bien passé (ou si une autre exécution tournait déjà),
 * 1 en cas d'erreur.
 *
 * En production (Docker), le service `cron` appelle plutôt POST /api/cron/alerts.
 */
import "dotenv/config";
import { pool } from "../src/db";
import { runAlerts } from "../src/lib/alerts/engine";
import { runMaintenance } from "../src/lib/maintenance";

async function main() {
  const report = await runAlerts(new Date());
  await runMaintenance();
  // runAlerts journalise déjà son rapport en JSON
  return report.ok ? 0 : 1;
}

main()
  .then(async (code) => {
    await pool.end();
    process.exit(code);
  })
  .catch(async (e) => {
    console.error(JSON.stringify({ src: "alerts", level: "error", event: "run_crashed", error: String(e?.stack ?? e) }));
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
