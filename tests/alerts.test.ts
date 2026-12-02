/**
 * Tests d'intégration du moteur d'alertes, sur une VRAIE base PostgreSQL.
 *
 * Base utilisée : TEST_DATABASE_URL, sinon DATABASE_URL (.env). Les tables de données
 * sont VIDÉES : par sécurité, les tests ne tournent que si le nom de la base contient
 * « test » ou « alerts » (sinon ils sont ignorés).
 *
 * Les envois (WhatsApp, push, e-mail) sont remplacés par des faux qui enregistrent les messages.
 * Fuseau des tests : Africa/Nouakchott (= UTC), ce qui rend les heures lisibles.
 */
import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SendResult } from "@/lib/alerts/channels/whatsapp";
import type { AlertDeps } from "@/lib/alerts/engine";

const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "";
process.env.DATABASE_URL = url;
const dbName = url.split("/").pop()?.split("?")[0] ?? "";
const enabled = /test|alerts/i.test(dbName);

type Engine = typeof import("@/lib/alerts/engine");
type Db = typeof import("@/db");
let engine: Engine;
let D: Db;

const H = 3_600_000;
const at = (iso: string) => new Date(iso);
const plus = (d: Date, hours: number) => new Date(d.getTime() + hours * H);

const ADMIN = "22240000001";
const SETTINGS_ADMIN = "22240000002";
const TEAM = "22240000003";
const OTHER_TEAM = "22240000004";
const STUDENT = "22230000001";
const STUDENT_2 = "22230000002";

// ─── Faux canaux ─────────────────────────────────────────────────────────────

type Sent = { to: string; text: string };
function fakes(opts: { wa?: (to: string, text: string) => SendResult | Promise<SendResult>; delayMs?: number } = {}) {
  const wa: Sent[] = [];
  const push: { studentId: number; title: string; body: string; url: string }[] = [];
  const email: { to: string; subject: string; text: string }[] = [];
  const wait = () => (opts.delayMs ? new Promise((r) => setTimeout(r, opts.delayMs)) : Promise.resolve());
  const deps: Partial<AlertDeps> = {
    sendWhatsapp: async (to, text) => {
      await wait();
      const r = opts.wa ? await opts.wa(to, text) : ({ ok: true } as const);
      if (r.ok) wa.push({ to, text });
      return r;
    },
    sendPush: async (studentId, p) => {
      await wait();
      push.push({ studentId, ...p });
      return { ok: true };
    },
    sendEmail: async (to, subject, text) => {
      email.push({ to, subject, text });
      return { ok: true };
    },
    sleep: async () => undefined,
    log: () => undefined,
    whatsappPauseMs: 0,
    whatsappEnabled: true,
    pushEnabled: true,
    emailEnabled: true,
  };
  // `to` : messages d'alerte reçus par un numéro (hors résumé hebdomadaire, testé à part)
  const to = (n: string) => wa.filter((m) => m.to === n && !m.text.includes("Résumé de la semaine"));
  return { deps, wa, push, email, to };
}

// ─── Données de test ─────────────────────────────────────────────────────────

let schoolId: number;
let otherSchoolId: number;
let speciesId: number;

async function reset() {
  await D.pool.query(`truncate table deliveries, alerts, push_subscriptions, monthly_photos, waterings, sponsorships,
    students, trees, staff_schools, staff_users, schools, settings, sessions restart identity cascade`);
}

async function setSettings(values: Record<string, unknown>) {
  for (const [key, value] of Object.entries(values)) {
    await D.db
      .insert(D.schema.settings)
      .values({ key, value: value as object })
      .onConflictDoUpdate({ target: D.schema.settings.key, set: { value: value as object } });
  }
}

async function seedBase() {
  const [city] = await D.db.select().from(D.schema.cities).limit(1);
  const cityId =
    city?.id ??
    (await D.db.insert(D.schema.cities).values({ nameFr: "Nouakchott", nameAr: "نواكشوط", lat: 18.07, lng: -15.95 }).returning())[0].id;
  const [sp] = await D.db.select().from(D.schema.species).limit(1);
  speciesId =
    sp?.id ??
    (await D.db.insert(D.schema.species).values({ nameFr: "Neem", nameAr: "النيم", waterLiters: 10, intervalDaysHot: 2, intervalDaysCool: 4 }).returning())[0].id;

  [{ id: schoolId }, { id: otherSchoolId }] = await D.db
    .insert(D.schema.schools)
    .values([
      { cityId, nameFr: "Collège Test", nameAr: "إعدادية الاختبار", lat: 18.08, lng: -15.96 },
      { cityId, nameFr: "Autre collège", nameAr: "إعدادية أخرى", lat: 18.09, lng: -15.97 },
    ])
    .returning({ id: D.schema.schools.id });

  const staff = await D.db
    .insert(D.schema.staffUsers)
    .values([
      { name: "Admin", email: "admin@test.local", passwordHash: "x", role: "admin", whatsapp: ADMIN },
      { name: "Équipe", email: "team@test.local", passwordHash: "x", role: "team", whatsapp: TEAM },
      { name: "Autre équipe", email: "team2@test.local", passwordHash: "x", role: "team", whatsapp: OTHER_TEAM },
      { name: "Inactif", email: "off@test.local", passwordHash: "x", role: "admin", whatsapp: "22240000009", active: false },
    ])
    .returning({ id: D.schema.staffUsers.id });
  await D.db.insert(D.schema.staffSchools).values([
    { staffId: staff[1].id, schoolId },
    { staffId: staff[2].id, schoolId: otherSchoolId },
  ]);

  await setSettings({
    timezone: "Africa/Nouakchott",
    hotSeasonMonths: [4, 5, 6, 7, 8, 9, 10], // janvier = saison fraîche
    lateAfterHours: 12,
    criticalAfterHours: 48,
    quietHoursStart: 0, // pas d'heures calmes sauf dans le test dédié
    quietHoursEnd: 0,
    maxMessagesPerDay: 10,
    deliveryFailThreshold: 3,
    photoReminderDay: 1,
    photoRelaunchDay: 7,
    photoAdminDay: 14,
    adminWhatsapps: [SETTINGS_ADMIN],
    weeklySummaryEmails: [],
  });
}

async function addStudent(whatsapp = STUDENT, firstName = "Aminata") {
  const [s] = await D.db
    .insert(D.schema.students)
    .values({ schoolId, firstName, lastName: "Diallo", whatsapp, codeHash: "x", lang: "fr" })
    .returning();
  return s;
}

/** Arbre de l'école de test ; intervalle saison fraîche en jours. */
async function addTree(opts: { plantedAt: Date; intervalDays?: number; sponsorId?: number | null; lastWateredAt?: Date }) {
  const [t] = await D.db
    .insert(D.schema.trees)
    .values({
      schoolId,
      speciesId,
      qrToken: `qr-${Math.random().toString(36).slice(2)}`,
      waterLiters: 10,
      intervalDaysHot: opts.intervalDays ?? 2,
      intervalDaysCool: opts.intervalDays ?? 2,
      plantedAt: opts.plantedAt,
    })
    .returning();
  if (opts.sponsorId) {
    await D.db.insert(D.schema.sponsorships).values({ treeId: t.id, studentId: opts.sponsorId, startsAt: at("2026-01-01T00:00:00Z") });
  }
  if (opts.lastWateredAt) await water(t.id, opts.lastWateredAt);
  return t;
}

async function water(treeId: number, when: Date) {
  await D.db.insert(D.schema.waterings).values({ treeId, liters: 10, wateredAt: when, receivedAt: when });
}

async function openAlerts(type?: string) {
  const rows = await D.db.select().from(D.schema.alerts);
  return rows.filter((a) => a.status === "open" && (!type || a.type === type));
}
async function deliveries() {
  return D.db.select().from(D.schema.deliveries);
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe.skipIf(!enabled)("moteur d'alertes (intégration)", () => {
  beforeAll(async () => {
    D = await import("@/db");
    engine = await import("@/lib/alerts/engine");
  });
  afterAll(async () => {
    await D?.pool.end();
  });
  beforeEach(async () => {
    await reset();
    await seedBase();
  });

  it("n'envoie qu'UNE notification d'arrosage, même après 5 exécutions", async () => {
    const st = await addStudent();
    await D.db.insert(D.schema.pushSubscriptions).values({ studentId: st.id, endpoint: "https://push.test/1", p256dh: "k", auth: "a" });
    // planté le 6 à 8 h, intervalle 2 j → à arroser le 8 à 8 h
    const tree = await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const f = fakes();
    let now = at("2027-01-08T09:00:00Z");
    for (let i = 0; i < 5; i++) {
      const r = await engine.runAlerts(now, f.deps);
      expect(r.ok, r.errors.join("\n")).toBe(true);
      now = plus(now, 1 / 6);
    }
    expect(f.to(STUDENT)).toHaveLength(1);
    const text = f.to(STUDENT)[0].text;
    expect(text).toContain("Aminata");
    expect(text).toContain(`AC-${String(tree.id).padStart(4, "0")}`);
    expect(text).toContain("Collège Test");
    expect(text).toContain("إعدادية الاختبار"); // arabe dans le même message
    expect(text).toMatch(/\/app$/);
    expect(text.indexOf("Bonjour")).toBeLessThan(text.indexOf("مرحبا")); // français puis arabe
    expect(f.push).toHaveLength(1);
    expect(f.push[0].url).toMatch(/\/app$/);
    expect(await openAlerts("watering_due")).toHaveLength(1);
    expect((await openAlerts("watering_due"))[0].escalation).toBe(1);
    expect([ADMIN, SETTINGS_ADMIN, TEAM].flatMap(f.to)).toHaveLength(0); // aucun admin dérangé
  });

  it("escalade : orange → relance parrain, rouge → admins (une fois), puis résolution après arrosage", async () => {
    const st = await addStudent();
    const tree = await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const due = at("2027-01-08T08:00:00Z");
    const f = fakes();

    await engine.runAlerts(plus(due, 1), f.deps); // à arroser
    await engine.runAlerts(plus(due, 13), f.deps); // orange
    await engine.runAlerts(plus(due, 13.2), f.deps);
    expect(f.to(STUDENT)).toHaveLength(2);
    expect(f.to(STUDENT)[1].text).toContain("13 h");
    expect(await openAlerts("watering_late")).toHaveLength(1);
    expect(f.to(ADMIN)).toHaveLength(0);

    await engine.runAlerts(plus(due, 49), f.deps); // rouge
    await engine.runAlerts(plus(due, 49.2), f.deps);
    expect(f.to(STUDENT)).toHaveLength(2); // pas de nouveau message au parrain
    for (const n of [ADMIN, SETTINGS_ADMIN, TEAM]) {
      expect(f.to(n), n).toHaveLength(1);
      expect(f.to(n)[0].text).toContain(`/admin/trees/${tree.id}`);
    }
    expect(f.to(OTHER_TEAM)).toHaveLength(0); // équipe d'un autre collège
    expect(f.to("22240000009")).toHaveLength(0); // compte inactif
    expect(await openAlerts("watering_critical")).toHaveLength(1);

    // Arrosage → toutes les alertes d'arrosage sont résolues
    await water(tree.id, plus(due, 50));
    const r = await engine.runAlerts(plus(due, 50.1), f.deps);
    expect(r.resolved).toBe(3);
    const rows = await D.db.select().from(D.schema.alerts);
    for (const a of rows.filter((x) => x.type.startsWith("watering"))) {
      expect(a.status).toBe("resolved");
      expect(a.resolvedAt).not.toBeNull();
    }
    expect(await openAlerts()).toHaveLength(0);
  });

  it("arbre déjà en retard au premier passage : un seul message (« en retard ») au parrain", async () => {
    const st = await addStudent();
    await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const f = fakes();
    await engine.runAlerts(at("2027-01-08T22:00:00Z"), f.deps); // 14 h de retard
    expect(f.to(STUDENT)).toHaveLength(1);
    expect(f.to(STUDENT)[0].text).toContain("attend son eau");
    expect(await openAlerts("watering_due")).toHaveLength(1);
    expect(await openAlerts("watering_late")).toHaveLength(1);
  });

  it("heures calmes : l'envoi est reporté (non réservé), puis part le matin", async () => {
    await setSettings({ quietHoursStart: 21, quietHoursEnd: 7 });
    const st = await addStudent();
    // à arroser le 8 à 20 h 30
    await addTree({ plantedAt: at("2027-01-06T20:30:00Z"), sponsorId: st.id });
    const f = fakes();
    const r1 = await engine.runAlerts(at("2027-01-08T22:00:00Z"), f.deps);
    expect(r1.postponed).toBeGreaterThan(0);
    expect(f.wa).toHaveLength(0);
    expect(await deliveries()).toHaveLength(0); // rien de réservé
    expect(await openAlerts("watering_due")).toHaveLength(1); // l'alerte reste visible

    await engine.runAlerts(at("2027-01-09T03:00:00Z"), f.deps);
    expect(f.wa).toHaveLength(0);

    await engine.runAlerts(at("2027-01-09T07:05:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(1);
    await engine.runAlerts(at("2027-01-09T07:15:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(1);
  });

  it("plafond quotidien par destinataire : le surplus part le lendemain", async () => {
    await setSettings({ maxMessagesPerDay: 2, lateAfterHours: 100, criticalAfterHours: 200 });
    const st = await addStudent();
    for (let i = 0; i < 3; i++) await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const f = fakes();
    const r1 = await engine.runAlerts(at("2027-01-08T09:00:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(2);
    expect(r1.postponed).toBe(1);
    await engine.runAlerts(at("2027-01-08T15:00:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(2);

    await engine.runAlerts(at("2027-01-09T00:10:00Z"), f.deps); // nouveau jour local
    expect(f.to(STUDENT)).toHaveLength(3);
    await engine.runAlerts(at("2027-01-09T00:20:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(3);
  });

  it("3 échecs WhatsApp → « parrain injoignable » (admins prévenus une fois), résolu au premier succès", async () => {
    const st = await addStudent();
    for (let i = 0; i < 3; i++) await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    let failing = true;
    const f = fakes({ wa: (to) => (to === STUDENT && failing ? { ok: false, error: "http_422:not on whatsapp" } : { ok: true }) });

    const r1 = await engine.runAlerts(at("2027-01-08T09:00:00Z"), f.deps);
    expect(r1.failed).toBe(3);
    const [student] = await D.db.select().from(D.schema.students);
    expect(student.whatsappFailCount).toBe(3);
    expect(student.whatsappFailedAt).not.toBeNull();
    const failed = (await deliveries()).filter((d) => d.status === "failed");
    expect(failed).toHaveLength(3);
    expect(failed[0].error).toContain("http_422");
    expect(await openAlerts("delivery_failed")).toHaveLength(1);
    expect(f.to(ADMIN)).toHaveLength(1);
    expect(f.to(ADMIN)[0].text).toContain("Aminata D."); // prénom + initiale, jamais le numéro
    expect(f.to(ADMIN)[0].text).not.toContain(STUDENT);
    expect(f.to(ADMIN)[0].text).toContain(`/admin/students/${st.id}`);

    await engine.runAlerts(at("2027-01-08T09:10:00Z"), f.deps);
    expect(f.to(ADMIN)).toHaveLength(1); // pas de doublon
    expect((await D.db.select().from(D.schema.students))[0].whatsappFailCount).toBe(3); // pas de renvoi

    // Le numéro remarche : les relances « en retard » passent → compteur remis à zéro, alerte résolue
    failing = false;
    await engine.runAlerts(at("2027-01-08T21:00:00Z"), f.deps);
    expect(f.to(STUDENT).length).toBeGreaterThan(0);
    const [after] = await D.db.select().from(D.schema.students);
    expect(after.whatsappFailCount).toBe(0);
    expect(after.whatsappFailedAt).toBeNull();
    expect(await openAlerts("delivery_failed")).toHaveLength(0);
  });

  it("WAHA injoignable : échec journalisé, pas compté contre le parrain, renvoyé à l'exécution suivante", async () => {
    const st = await addStudent();
    await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    let down = true;
    const f = fakes({ wa: () => (down ? { ok: false, error: "network:ECONNREFUSED" } : { ok: true }) });
    const r1 = await engine.runAlerts(at("2027-01-08T09:00:00Z"), f.deps);
    expect(r1.failed).toBe(1);
    expect((await deliveries()).filter((d) => d.status === "failed" && d.channel === "whatsapp")).toHaveLength(1);
    expect((await D.db.select().from(D.schema.students))[0].whatsappFailCount).toBe(0);

    down = false;
    await engine.runAlerts(at("2027-01-08T09:10:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-08T09:20:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(1);
    expect((await openAlerts("watering_due"))[0].escalation).toBe(1);
  });

  it("photo du mois : rappel (étape 1), relance (étape 2), admins (étape 3), résolue à la réception", async () => {
    const st = await addStudent();
    // arrosé le 1er, intervalle 30 j : aucune alerte d'arrosage pendant le test
    const tree = await addTree({ plantedAt: at("2026-11-01T08:00:00Z"), intervalDays: 30, sponsorId: st.id, lastWateredAt: at("2027-01-01T00:00:00Z") });
    // planté il y a moins de 20 jours : pas concerné ce mois-ci
    const young = await addTree({ plantedAt: at("2026-12-25T08:00:00Z"), intervalDays: 30, sponsorId: st.id, lastWateredAt: at("2027-01-01T00:00:00Z") });
    const f = fakes();

    await engine.runAlerts(at("2027-01-01T10:00:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-03T10:00:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(1);
    expect(f.to(STUDENT)[0].text).toContain("photographier");
    const photoAlerts = await openAlerts("photo_missing");
    expect(photoAlerts).toHaveLength(1);
    expect(photoAlerts[0].treeId).toBe(tree.id);
    expect(photoAlerts[0].dedupKey).toBe(`tree:${tree.id}:2027-01`);
    expect(photoAlerts.some((a) => a.treeId === young.id)).toBe(false);

    await engine.runAlerts(at("2027-01-07T10:00:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-08T10:00:00Z"), f.deps);
    expect(f.to(STUDENT)).toHaveLength(2);
    expect(f.to(STUDENT)[1].text).toContain("manque encore");
    expect(f.to(ADMIN)).toHaveLength(0);

    await engine.runAlerts(at("2027-01-14T10:00:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-15T10:00:00Z"), f.deps);
    expect(f.to(ADMIN)).toHaveLength(1);
    expect(f.to(ADMIN)[0].text).toContain("Photo du mois manquante");
    expect(f.to(STUDENT)).toHaveLength(2);
    expect((await openAlerts("photo_missing"))[0].escalation).toBe(3);

    await D.db.insert(D.schema.monthlyPhotos).values({ treeId: tree.id, month: "2027-01", heightCm: 40, photo: "monthly/x.webp" });
    await engine.runAlerts(at("2027-01-15T10:10:00Z"), f.deps);
    expect(await openAlerts("photo_missing")).toHaveLength(0);
  });

  it("arbre sans parrain : alerte console sans WhatsApp, résolue dès qu'il a un parrain (parrainage temporaire expiré = aucun)", async () => {
    const st = await addStudent();
    const tree = await addTree({ plantedAt: at("2027-01-06T08:00:00Z") });
    await D.db.insert(D.schema.sponsorships).values({
      treeId: tree.id,
      studentId: st.id,
      temporary: true,
      startsAt: at("2026-12-01T00:00:00Z"),
      endsAt: at("2027-01-01T00:00:00Z"),
    });
    const f = fakes();
    await engine.runAlerts(at("2027-01-07T09:00:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-07T09:10:00Z"), f.deps);
    expect(await openAlerts("no_sponsor")).toHaveLength(1);
    expect([ADMIN, SETTINGS_ADMIN, TEAM, STUDENT].flatMap(f.to)).toHaveLength(0); // console seulement

    await D.db.insert(D.schema.sponsorships).values({ treeId: tree.id, studentId: st.id, temporary: true, startsAt: at("2027-01-07T00:00:00Z"), endsAt: at("2027-02-01T00:00:00Z") });
    await engine.runAlerts(at("2027-01-07T09:20:00Z"), f.deps);
    expect(await openAlerts("no_sponsor")).toHaveLength(0);
  });

  it("arbre mort : ses alertes ouvertes sont résolues", async () => {
    const st = await addStudent();
    const tree = await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const orphan = await addTree({ plantedAt: at("2027-01-06T08:00:00Z") });
    const f = fakes();
    await engine.runAlerts(at("2027-01-10T09:00:00Z"), f.deps); // rouge
    expect((await openAlerts()).filter((a) => a.treeId === tree.id)).toHaveLength(3);
    expect((await openAlerts()).filter((a) => a.treeId === orphan.id).length).toBeGreaterThan(0);

    await D.db.update(D.schema.trees).set({ status: "dead", deadAt: at("2027-01-10T09:05:00Z") }).where(inArray(D.schema.trees.id, [tree.id, orphan.id]));
    await engine.runAlerts(at("2027-01-10T09:10:00Z"), f.deps);
    expect(await openAlerts()).toHaveLength(0);
  });

  it("deux exécutions en parallèle : aucun doublon (avec verrou, et même sans verrou)", async () => {
    const st = await addStudent();
    const st2 = await addStudent(STUDENT_2, "Moussa");
    for (let i = 0; i < 3; i++) await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st.id });
    const t = await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: st2.id });
    await D.db.insert(D.schema.sponsorships).values({ treeId: t.id, studentId: st.id, startsAt: at("2026-01-01T00:00:00Z") });

    // 1) Avec le verrou consultatif
    const f1 = fakes({ delayMs: 30 });
    const now = at("2027-01-08T09:00:00Z");
    const reports = await Promise.all([engine.runAlerts(now, f1.deps), engine.runAlerts(now, f1.deps), engine.runAlerts(now, f1.deps)]);
    expect(reports.every((r) => r.ok)).toBe(true);
    expect(f1.to(STUDENT)).toHaveLength(4);
    expect(f1.to(STUDENT_2)).toHaveLength(1);

    // 2) Sans verrou : la réservation dans `deliveries` suffit à empêcher les doublons
    await reset();
    await seedBase();
    const a = await addStudent();
    for (let i = 0; i < 4; i++) await addTree({ plantedAt: at("2027-01-06T08:00:00Z"), sponsorId: a.id });
    const f2 = fakes({ delayMs: 20 });
    const noLock = { ...f2.deps, useLock: false };
    await Promise.all([engine.runAlerts(now, noLock), engine.runAlerts(now, noLock), engine.runAlerts(now, noLock)]);
    expect(f2.to(STUDENT)).toHaveLength(4);
    const alerts = await D.db.select().from(D.schema.alerts);
    expect(alerts.filter((x) => x.type === "watering_due")).toHaveLength(4);
    const keys = (await deliveries()).map((d) => `${d.dedupKey}|${d.channel}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("résumé hebdomadaire : une fois par semaine (e-mail + WhatsApp admins)", async () => {
    await setSettings({ weeklySummaryEmails: ["region@test.local"] });
    await addTree({ plantedAt: at("2027-01-06T08:00:00Z") }); // sans parrain
    const f = fakes();
    await engine.runAlerts(at("2027-01-10T10:00:00Z"), f.deps); // dimanche : pas de résumé
    expect(f.email).toHaveLength(0);

    const r = await engine.runAlerts(at("2027-01-11T08:00:00Z"), f.deps); // lundi, semaine 02
    expect(r.weekly?.week).toBe("2027-W02");
    expect(f.email).toHaveLength(1);
    expect(f.email[0].text).toContain("Arbres sans parrain : 1");
    expect(f.email[0].text).toContain("أشجار بلا عراب: 1");
    expect(f.email[0].text).toContain("Collège Test");
    expect(f.wa.filter((m) => m.to === ADMIN && m.text.includes("2027-W02"))).toHaveLength(1);
    expect(f.wa.filter((m) => m.to === SETTINGS_ADMIN && m.text.includes("2027-W02"))).toHaveLength(1);
    expect(f.wa.filter((m) => m.to === TEAM && m.text.includes("2027-W02"))).toHaveLength(0); // équipe : pas de résumé

    await engine.runAlerts(at("2027-01-11T08:10:00Z"), f.deps);
    await engine.runAlerts(at("2027-01-12T08:10:00Z"), f.deps); // mardi (rattrapage) : déjà envoyé
    await engine.runAlerts(at("2027-01-13T08:10:00Z"), f.deps);
    expect(f.email).toHaveLength(1);
    await engine.runAlerts(at("2027-01-20T08:00:00Z"), f.deps); // mercredi de la semaine 03 : rien
    expect(f.email).toHaveLength(1);
    await engine.runAlerts(at("2027-01-19T06:00:00Z"), f.deps); // mardi semaine 03 (rattrapage)
    expect(f.email).toHaveLength(2);
    expect(f.email[1].subject).toContain("2027-W03");
    expect(f.wa.filter((m) => m.text.includes("2027-W02"))).toHaveLength(2);
  });

  it("route cron : 401 sans secret valide", async () => {
    const { POST } = await import("@/app/api/cron/alerts/route");
    const call = (auth?: string) =>
      POST(new Request("http://x/api/cron/alerts", { method: "POST", headers: auth ? { authorization: auth } : {} }));
    const old = process.env.CRON_SECRET;
    try {
      process.env.CRON_SECRET = "";
      expect((await call("Bearer ")).status).toBe(401);
      process.env.CRON_SECRET = "un-secret-de-test-assez-long";
      expect((await call()).status).toBe(401);
      expect((await call("Bearer mauvais")).status).toBe(401);
      expect((await call("Basic un-secret-de-test-assez-long")).status).toBe(401);
    } finally {
      process.env.CRON_SECRET = old;
    }
  });
});
