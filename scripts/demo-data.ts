/**
 * Données de DÉMONSTRATION pour développer et tester le site public.
 *   npx tsx scripts/demo-data.ts
 *
 * - 4 collèges dans Nouakchott, 200 arbres, des collégiens, des parrainages,
 *   60 jours d'arrosages (certains arbres en retard → orange / rouge), quelques morts
 *   et remplacements, des photos mensuelles avec des hauteurs croissantes.
 * - Idempotent : les données de démonstration sont effacées puis recréées à chaque lancement
 *   (les états restent donc cohérents avec la date du jour).
 * - Refuse de tourner en production, et refuse d'effacer une base qui contient
 *   d'autres collèges que ceux de la démonstration.
 */
import "dotenv/config";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, schema, pool } from "../src/db";
import { DEFAULT_SETTINGS, type AppSettings } from "../src/lib/domain/settings-defaults";

if (process.env.NODE_ENV === "production") {
  console.error("✘ demo-data refuse de tourner avec NODE_ENV=production");
  process.exit(1);
}

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.now();
const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR ?? "./storage/uploads");

// Générateur pseudo-aléatoire déterministe (mêmes données à chaque lancement)
let seed = 20261202;
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const between = (a: number, b: number) => a + rand() * (b - a);
const pickOne = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];

const SCHOOLS = [
  { nameFr: "Collège 1", nameAr: "الإعدادية 1", lat: 18.1003, lng: -15.9741, trees: 60 }, // Tevragh Zeina
  { nameFr: "Collège 2", nameAr: "الإعدادية 2", lat: 18.0912, lng: -15.9468, trees: 50 }, // Ksar
  { nameFr: "Collège 3", nameAr: "الإعدادية 3", lat: 18.0528, lng: -15.9402, trees: 50 }, // Arafat
  { nameFr: "Collège 4", nameAr: "الإعدادية 4", lat: 18.0693, lng: -15.9866, trees: 40 }, // Sebkha
];

const FIRST = ["Aminetou", "Mohamed", "Fatimetou", "Ahmed", "Mariem", "Sidi", "Khadijetou", "Cheikh", "Aïcha", "Moussa",
  "Zeinabou", "Abdallahi", "Lalla", "Brahim", "Coumba", "Ousmane", "Vatimetou", "El Hacen", "Salka", "Yacoub"];
const LAST = ["Ould Ahmedou", "Mint Sidi", "Diallo", "Ould Cheikh", "Mint Brahim", "Sow", "Ould Mohamed", "Ba",
  "Mint Abdallahi", "Kane", "Ould Bellal", "Mint Ely", "Sy", "Ould Mahmoud", "Camara"];

/** Photo factice : ciel, sable et un jeune arbre dont la taille suit la hauteur mesurée. */
async function fakePhoto(heightCm: number, hue: number): Promise<string> {
  const crown = 40 + heightCm * 0.9;
  const trunk = 30 + heightCm * 0.8;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#e8f3ec"/><stop offset="1" stop-color="#f6efe0"/>
      </linearGradient>
      <radialGradient id="leaf" cx="0.4" cy="0.35" r="0.7">
        <stop offset="0" stop-color="hsl(${hue},55%,52%)"/><stop offset="1" stop-color="hsl(${hue},60%,28%)"/>
      </radialGradient>
    </defs>
    <rect width="640" height="480" fill="url(#sky)"/>
    <rect y="380" width="640" height="100" fill="#e4d6b6"/>
    <rect x="${320 - 6}" y="${380 - trunk}" width="12" height="${trunk}" rx="5" fill="#7a5a3a"/>
    <ellipse cx="320" cy="${380 - trunk - crown * 0.35}" rx="${crown * 0.75}" ry="${crown * 0.6}" fill="url(#leaf)"/>
  </svg>`;
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 70 }).toBuffer();
  const name = `monthly/${Date.now()}-${randomBytes(9).toString("base64url")}.webp`;
  await writeFile(path.join(UPLOAD_ROOT, name), buf);
  return name;
}

function monthKey(t: number) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nouakchott", year: "numeric", month: "2-digit" })
    .formatToParts(new Date(t));
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

/** Paramètres (base + valeurs par défaut) — src/lib/settings.ts est réservé au serveur Next. */
async function getSettingsForScript(): Promise<AppSettings> {
  const rows = await db.select().from(schema.settings);
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) merged[r.key] = r.value;
  return merged as AppSettings;
}

async function main() {
  const s = await getSettingsForScript();

  // Garde-fou : ne jamais effacer une base qui contient de vrais collèges.
  const existing = await db.select({ nameFr: schema.schools.nameFr }).from(schema.schools);
  const demoNames = new Set(SCHOOLS.map((x) => x.nameFr));
  if (existing.some((e) => !demoNames.has(e.nameFr))) {
    throw new Error("La base contient des collèges hors démonstration : abandon.");
  }

  // Ville et espèces (comme scripts/seed.ts)
  let [city] = await db.select().from(schema.cities).limit(1);
  if (!city) {
    [city] = await db.insert(schema.cities)
      .values({ nameFr: "Nouakchott", nameAr: "نواكشوط", country: "MR", lat: 18.0735, lng: -15.9582 })
      .returning();
  }
  let species = await db.select().from(schema.species);
  if (!species.length) {
    species = await db.insert(schema.species).values([
      { nameFr: "Neem", nameAr: "النيم", waterLiters: 10, intervalDaysHot: 2, intervalDaysCool: 4, co2KgPerYear: 20 },
      { nameFr: "Acacia", nameAr: "الطلح", waterLiters: 8, intervalDaysHot: 3, intervalDaysCool: 5, co2KgPerYear: 15 },
      { nameFr: "Prosopis", nameAr: "البروسوبيس", waterLiters: 8, intervalDaysHot: 3, intervalDaysCool: 6, co2KgPerYear: 18 },
    ]).returning();
  }

  // Remise à zéro des données de démonstration
  await db.execute(sql`truncate table deliveries, alerts, push_subscriptions, monthly_photos, waterings,
    sponsorships, trees, students, schools restart identity cascade`);
  await db.execute(sql`delete from sessions where kind = 'student'`);
  // Les photos de la démo précédente sont supprimées (base de démonstration uniquement)
  await rm(path.join(UPLOAD_ROOT, "monthly"), { recursive: true, force: true });
  await mkdir(path.join(UPLOAD_ROOT, "monthly"), { recursive: true });

  const codeHash = await bcrypt.hash("000000", 4); // code factice, identique pour tous
  let phone = 22230000000;
  let photos = 0;
  let wateringCount = 0;

  for (const sc of SCHOOLS) {
    const [school] = await db.insert(schema.schools)
      .values({ cityId: city.id, nameFr: sc.nameFr, nameAr: sc.nameAr, lat: sc.lat, lng: sc.lng })
      .returning();

    // Collégiens
    const nStudents = Math.ceil(sc.trees * 0.6);
    const studentRows = await db.insert(schema.students).values(
      Array.from({ length: nStudents }, (_, i) => ({
        schoolId: school.id,
        firstName: pickOne(FIRST),
        lastName: pickOne(LAST),
        className: pickOne(["6e A", "6e B", "5e A", "5e B", "4e A", "3e A"]),
        whatsapp: String(phone + i * 7 + Math.floor(rand() * 5)),
        codeHash,
        lang: rand() < 0.6 ? ("ar" as const) : ("fr" as const),
      })),
    ).returning({ id: schema.students.id });
    phone += nStudents * 7 + 10;

    for (let i = 0; i < sc.trees; i++) {
      const sp = species[i % species.length];
      const plantedAt = NOW - between(75, 165) * DAY;
      const roll = rand();
      // ~4 % morts, ~1,5 % remplacés (avec un nouvel arbre), le reste vivant
      const fate = roll < 0.04 ? "dead" : roll < 0.055 ? "replaced" : "alive";
      const deadAt = fate === "alive" ? null : NOW - between(10, 40) * DAY;

      const [tree] = await db.insert(schema.trees).values({
        schoolId: school.id,
        speciesId: sp.id,
        qrToken: randomBytes(24).toString("base64url"),
        waterLiters: sp.waterLiters,
        intervalDaysHot: sp.intervalDaysHot,
        intervalDaysCool: sp.intervalDaysCool,
        status: fate as "alive" | "dead" | "replaced",
        plantedAt: new Date(plantedAt),
        deadAt: deadAt ? new Date(deadAt) : null,
        createdAt: new Date(plantedAt),
      }).returning();

      // Parrains : 1 ou 2, quelques arbres sans parrain
      const sponsors: number[] = [];
      if (rand() > 0.04) {
        sponsors.push(studentRows[i % nStudents].id);
        if (rand() < 0.45) sponsors.push(studentRows[(i + 7) % nStudents].id);
      }
      if (sponsors.length) {
        await db.insert(schema.sponsorships).values(
          sponsors.map((studentId) => ({ treeId: tree.id, studentId, startsAt: new Date(plantedAt) })),
        );
      }

      // Dernier arrosage selon l'état visé (saison fraîche en décembre → intervalle « cool »)
      const isHot = (t: number) => s.hotSeasonMonths.includes(Number(monthKey(t).slice(5)));
      const intervalDays = (t: number) => (isHot(t) ? sp.intervalDaysHot : sp.intervalDaysCool);
      const interval = intervalDays(NOW);
      let last: number;
      if (fate !== "alive") last = deadAt! - between(1, 3) * DAY;
      else {
        const h = rand();
        if (h < 0.74) last = NOW - between(0.1, interval - 0.2) * DAY; // vert
        else if (h < 0.88) last = NOW - interval * DAY - between(s.lateAfterHours + 2, s.criticalAfterHours - 4) * HOUR; // orange
        else last = NOW - interval * DAY - between(s.criticalAfterHours + 10, 8 * 24) * HOUR; // rouge
      }

      // Historique sur 60 jours : on remonte depuis le dernier arrosage
      const start = Math.max(plantedAt, NOW - 60 * DAY);
      const rows: (typeof schema.waterings.$inferInsert)[] = [];
      for (let t = last; t > start; t -= (intervalDays(t) + between(-0.3, 0.6)) * DAY) {
        rows.push({
          treeId: tree.id,
          studentId: sponsors.length ? pickOne(sponsors) : null,
          liters: sp.waterLiters,
          wateredAt: new Date(t),
          receivedAt: new Date(t),
        });
      }
      if (rows.length) await db.insert(schema.waterings).values(rows);
      wateringCount += rows.length;

      // Photos mensuelles : du mois de plantation au mois courant (ou au décès)
      const end = deadAt ?? NOW;
      let height = between(25, 55);
      const hue = 125 + Math.floor(rand() * 25);
      const photoRows: (typeof schema.monthlyPhotos.$inferInsert)[] = [];
      const seen = new Set<string>();
      for (let t = plantedAt + 3 * DAY; t <= end; t += 30 * DAY) {
        const m = monthKey(t);
        if (seen.has(m)) continue;
        seen.add(m);
        if (photoRows.length && rand() < 0.08) continue; // photo manquée de temps en temps
        photoRows.push({
          treeId: tree.id,
          studentId: sponsors[0] ?? null,
          month: m,
          heightCm: Math.round(height),
          photo: await fakePhoto(height, hue),
          createdAt: new Date(t),
        });
        height += fate === "alive" ? between(3, 9) : between(0, 2);
      }
      if (photoRows.length) await db.insert(schema.monthlyPhotos).values(photoRows);
      photos += photoRows.length;

      // Un arbre remplacé reçoit son successeur, planté au même endroit (même collège)
      if (fate === "replaced") {
        const repPlanted = deadAt! + between(2, 6) * DAY;
        const [rep] = await db.insert(schema.trees).values({
          schoolId: school.id,
          speciesId: sp.id,
          qrToken: randomBytes(24).toString("base64url"),
          waterLiters: sp.waterLiters,
          intervalDaysHot: sp.intervalDaysHot,
          intervalDaysCool: sp.intervalDaysCool,
          status: "alive",
          plantedAt: new Date(repPlanted),
          replacesTreeId: tree.id,
          createdAt: new Date(repPlanted),
        }).returning();
        if (sponsors.length) {
          await db.insert(schema.sponsorships).values(
            sponsors.map((studentId) => ({ treeId: rep.id, studentId, startsAt: new Date(repPlanted) })),
          );
        }
        const repRows: (typeof schema.waterings.$inferInsert)[] = [];
        for (let t = NOW - between(0.2, 2) * DAY; t > repPlanted; t -= intervalDays(t) * DAY) {
          repRows.push({ treeId: rep.id, studentId: sponsors[0] ?? null, liters: sp.waterLiters, wateredAt: new Date(t), receivedAt: new Date(t) });
        }
        if (repRows.length) await db.insert(schema.waterings).values(repRows);
        wateringCount += repRows.length;
        await db.insert(schema.monthlyPhotos).values({
          treeId: rep.id, studentId: sponsors[0] ?? null, month: monthKey(NOW), heightCm: 30,
          photo: await fakePhoto(30, hue), createdAt: new Date(NOW),
        });
        photos++;
        i++; // le remplaçant compte dans le total du collège
      }
    }
  }

  const [{ n }] = (await db.execute(sql`select count(*)::int as n from trees`)).rows as { n: number }[];
  console.log(`✔ Démo : ${SCHOOLS.length} collèges, ${n} arbres, ${wateringCount} arrosages, ${photos} photos`);
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
