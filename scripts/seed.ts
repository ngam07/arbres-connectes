/**
 * Données de départ : compte principal, ville de Nouakchott, 3 espèces.
 * Idempotent : peut être relancé sans créer de doublons.
 *   npm run db:seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, schema, pool } from "../src/db";

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("SEED_ADMIN_EMAIL et SEED_ADMIN_PASSWORD sont obligatoires");
  // Même règle que la console (audit F-15) : 10 caractères minimum, lettres et chiffres
  if (password.length < 10 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new Error("SEED_ADMIN_PASSWORD trop faible : 10 caractères minimum, avec lettres et chiffres");
  }

  const existing = await db
    .select({ id: schema.staffUsers.id })
    .from(schema.staffUsers)
    .where(sql`lower(${schema.staffUsers.email}) = ${email.toLowerCase()}`);
  if (!existing.length) {
    await db.insert(schema.staffUsers).values({
      name: "Compte principal",
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: "super_admin",
    });
    console.log(`✔ Compte principal créé : ${email}`);
  }

  const cities = await db.select().from(schema.cities);
  if (!cities.length) {
    await db.insert(schema.cities).values({ nameFr: "Nouakchott", nameAr: "نواكشوط", country: "MR", lat: 18.0735, lng: -15.9582 });
    console.log("✔ Ville : Nouakchott");
  }

  const species = await db.select().from(schema.species);
  if (!species.length) {
    // Valeurs indicatives, à ajuster dans la console (fiche espèce).
    await db.insert(schema.species).values([
      { nameFr: "Neem", nameAr: "النيم", waterLiters: 10, intervalDaysHot: 2, intervalDaysCool: 4, co2KgPerYear: 20 },
      { nameFr: "Acacia", nameAr: "الطلح", waterLiters: 8, intervalDaysHot: 3, intervalDaysCool: 5, co2KgPerYear: 15 },
      { nameFr: "Prosopis", nameAr: "البروسوبيس", waterLiters: 8, intervalDaysHot: 3, intervalDaysCool: 6, co2KgPerYear: 18 },
    ]);
    console.log("✔ Espèces : neem, acacia, prosopis");
  }
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
