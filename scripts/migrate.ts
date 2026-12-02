/**
 * Applique les migrations SQL du dossier `drizzle/` (production : pas de drizzle-kit).
 * Utilise la même table de suivi que drizzle-kit (drizzle.__drizzle_migrations) :
 * une base déjà migrée avec `npm run db:migrate` n'est pas rejouée.
 *
 *   tsx scripts/migrate.ts            (local)
 *   node scripts/migrate.js           (image Docker, version compilée)
 *
 * Attend que PostgreSQL soit prêt (jusqu'à ~60 s) avant d'abandonner.
 */
import "dotenv/config";
import path from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

async function waitForDb(pool: Pool, attempts = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query("select 1");
      return;
    } catch (e) {
      if (i >= attempts) throw e;
      console.log(`Base injoignable (essai ${i}/${attempts}), nouvel essai dans 2 s…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL est obligatoire");
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await waitForDb(pool);
    const migrationsFolder = path.resolve(process.env.MIGRATIONS_DIR ?? "./drizzle");
    await migrate(drizzle(pool), { migrationsFolder });
    console.log(`✔ Migrations appliquées (${migrationsFolder})`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error("✘ Échec des migrations :", e);
  process.exit(1);
});
