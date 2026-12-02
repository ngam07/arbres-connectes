/**
 * Données de test de la PWA (base DÉDIÉE uniquement : refuse toute autre base).
 * Efface collèges, arbres, collégiens, parrainages, arrosages, photos, sessions,
 * puis recrée un jeu connu. Utilisé par les tests vitest et le test navigateur.
 */
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, schema } from "../../src/db";

export const STUDENTS = {
  aminata: { firstName: "Aminata", lastName: "Ba", whatsapp: "22222000001", code: "111111" },
  moussa: { firstName: "Moussa", lastName: "Diallo", whatsapp: "22222000002", code: "222222" },
  fatou: { firstName: "Fatou", lastName: "Sow", whatsapp: "22222000003", code: "333333" },
} as const;

export type Seeded = Awaited<ReturnType<typeof seedPwa>>;

export function assertTestDb() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/\/arbres_pwa(\?|$)/.test(url)) throw new Error(`Base de test attendue (arbres_pwa), reçu : ${url}`);
}

export async function seedPwa() {
  assertTestDb();
  await db.execute(sql`truncate waterings, monthly_photos, sponsorships, push_subscriptions, alerts, deliveries,
    students, trees, staff_schools, schools, sessions, rate_limits, audit_log restart identity cascade`);

  const [city] = await db.select().from(schema.cities).limit(1);
  const sp = await db.select().from(schema.species).orderBy(schema.species.id);
  const [neem, acacia] = sp;

  const [s1, s2] = await db
    .insert(schema.schools)
    .values([
      { cityId: city.id, nameFr: "Collège Teyarett 1", nameAr: "إعدادية تيارت 1", lat: 18.11, lng: -15.95 },
      { cityId: city.id, nameFr: "Collège Ksar 2", nameAr: "إعدادية لكصر 2", lat: 18.09, lng: -15.97 },
    ])
    .returning();

  const planted = new Date(Date.now() - 30 * 24 * 3600_000);
  const mk = (schoolId: number, s: typeof neem, qrToken: string) => ({
    schoolId,
    speciesId: s.id,
    qrToken,
    waterLiters: s.waterLiters,
    intervalDaysHot: s.intervalDaysHot,
    intervalDaysCool: s.intervalDaysCool,
    plantedAt: planted,
  });
  const trees = await db
    .insert(schema.trees)
    .values([
      mk(s1.id, neem, "tok-arbre-un-AAAAAAAAAAAA"),
      mk(s1.id, acacia, "tok-arbre-deux-BBBBBBBBBB"),
      mk(s2.id, neem, "tok-arbre-trois-CCCCCCCCC"),
      mk(s1.id, neem, "tok-arbre-quatre-DDDDDDDD"),
      mk(s1.id, acacia, "tok-arbre-cinq-EEEEEEEEEE"),
    ])
    .returning();

  const hash = (c: string) => bcrypt.hash(c, 12);
  const [a, m, f] = await db
    .insert(schema.students)
    .values([
      { schoolId: s1.id, ...pickStudent("aminata"), codeHash: await hash(STUDENTS.aminata.code) },
      { schoolId: s1.id, ...pickStudent("moussa"), codeHash: await hash(STUDENTS.moussa.code) },
      { schoolId: s2.id, ...pickStudent("fatou"), codeHash: await hash(STUDENTS.fatou.code) },
    ])
    .returning();

  const past = new Date(Date.now() - 24 * 3600_000);
  await db.insert(schema.sponsorships).values([
    { treeId: trees[0].id, studentId: a.id, startsAt: past },
    { treeId: trees[0].id, studentId: m.id, startsAt: past },
    // parrainage temporaire en cours (vacances)
    { treeId: trees[1].id, studentId: a.id, temporary: true, startsAt: past, endsAt: new Date(Date.now() + 7 * 24 * 3600_000) },
    { treeId: trees[2].id, studentId: f.id, startsAt: past },
    { treeId: trees[3].id, studentId: a.id, startsAt: past },
    { treeId: trees[4].id, studentId: a.id, startsAt: past },
    { treeId: trees[4].id, studentId: m.id, startsAt: past },
    // parrainage terminé : ne compte plus
    { treeId: trees[2].id, studentId: a.id, startsAt: new Date(Date.now() - 20 * 24 * 3600_000), endsAt: past },
  ]);

  return {
    schools: [s1, s2],
    trees,
    students: { aminata: a, moussa: m, fatou: f },
  };
}

function pickStudent(k: keyof typeof STUDENTS) {
  const s = STUDENTS[k];
  return { firstName: s.firstName, lastName: s.lastName, whatsapp: s.whatsapp };
}
