/**
 * Tests du service d'arrosage et de la photo mensuelle, sur une VRAIE base PostgreSQL.
 * Ne tournent que si DATABASE_URL pointe vers la base de test « arbres_pwa » (sinon ignorés).
 */
import { isPwaTestDb } from "./fixtures/env";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "@/db";
import { recordWatering } from "@/lib/watering-service";
import { recordMonthlyPhoto } from "@/lib/monthly-photo-service";
import { seedPwa, type Seeded } from "./fixtures/seed-pwa";

async function png(): Promise<File> {
  const buf = await sharp({ create: { width: 40, height: 60, channels: 3, background: "#2a7" } }).png().toBuffer();
  return new File([new Uint8Array(buf)], "a.png", { type: "image/png" });
}

const count = async (treeId: number) =>
  (await db.select().from(schema.waterings).where(eq(schema.waterings.treeId, treeId))).length;

describe.skipIf(!isPwaTestDb)("watering-service (base réelle)", () => {
  let d: Seeded;
  beforeEach(async () => {
    d = await seedPwa();
  });
  afterAll(async () => {
    await pool.end();
  });

  it("premier arrosage accepté, second immédiat bloqué avec « par qui »", async () => {
    const { aminata, moussa } = d.students;
    const tok = d.trees[0].qrToken;
    const r1 = await recordWatering(aminata, { token: tok, liters: "10" });
    expect(r1).toMatchObject({ ok: true, duplicate: false });
    const r2 = await recordWatering(aminata, { token: tok, liters: "10" });
    expect(r2).toMatchObject({ ok: false, error: "too_soon", last: { by: "Aminata B." } });
    // L'autre parrain du même arbre est bloqué aussi (anti-surarrosage).
    const r3 = await recordWatering(moussa, { token: tok });
    expect(r3).toMatchObject({ ok: false, error: "too_soon" });
    expect(await count(d.trees[0].id)).toBe(1);
  });

  it("refuse un non-parrain, un jeton inconnu et une quantité hors limites", async () => {
    const tok = d.trees[0].qrToken;
    expect(await recordWatering(d.students.fatou, { token: tok })).toEqual({ ok: false, error: "not_sponsor" });
    // Parrainage terminé : plus le droit d'arroser.
    expect(await recordWatering(d.students.aminata, { token: d.trees[2].qrToken })).toEqual({ ok: false, error: "not_sponsor" });
    expect(await recordWatering(d.students.aminata, { token: "inconnu" })).toEqual({ ok: false, error: "not_found" });
    expect(await recordWatering(d.students.aminata, { token: tok, liters: "250" })).toEqual({ ok: false, error: "invalid" });
    expect(await recordWatering(d.students.aminata, { token: "../x" })).toEqual({ ok: false, error: "invalid" });
  });

  it("quantité par défaut = celle de l'arbre ; parrainage temporaire accepté", async () => {
    const r = await recordWatering(d.students.aminata, { token: d.trees[1].qrToken });
    expect(r.ok).toBe(true);
    const [w] = await db.select().from(schema.waterings).where(eq(schema.waterings.treeId, d.trees[1].id));
    expect(w.liters).toBe(d.trees[1].waterLiters);
    expect(w.studentId).toBe(d.students.aminata.id);
  });

  it("clientUuid renvoyé : « déjà reçu », un seul enregistrement", async () => {
    const input = { token: d.trees[3].qrToken, clientUuid: crypto.randomUUID(), clientTime: new Date().toISOString() };
    expect(await recordWatering(d.students.aminata, input)).toMatchObject({ ok: true, duplicate: false });
    expect(await recordWatering(d.students.aminata, input)).toMatchObject({ ok: true, duplicate: true });
    // Envois simultanés du même arrosage
    const again = { ...input, clientUuid: crypto.randomUUID() };
    await db.delete(schema.waterings).where(eq(schema.waterings.treeId, d.trees[3].id));
    const rs = await Promise.all([1, 2, 3].map(() => recordWatering(d.students.aminata, again)));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(rs.filter((r) => r.ok && !r.duplicate).length).toBe(1);
    expect(await count(d.trees[3].id)).toBe(1);
  });

  it("deux parrains scannent en même temps : un seul arrosage (verrou FOR UPDATE)", async () => {
    const tok = d.trees[4].qrToken;
    const rs = await Promise.all([
      recordWatering(d.students.aminata, { token: tok }),
      recordWatering(d.students.moussa, { token: tok }),
      recordWatering(d.students.aminata, { token: tok }),
      recordWatering(d.students.moussa, { token: tok }),
    ]);
    expect(rs.filter((r) => r.ok).length).toBe(1);
    expect(rs.filter((r) => !r.ok && r.error === "too_soon").length).toBe(3);
    expect(await count(d.trees[4].id)).toBe(1);
  });

  it("hors-ligne : heure du téléphone retenue si récente, sinon heure serveur", async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 3600_000);
    const r = await recordWatering(d.students.aminata, {
      token: d.trees[3].qrToken,
      clientUuid: crypto.randomUUID(),
      clientTime: twoHoursAgo.toISOString(),
    });
    expect(r.ok).toBe(true);
    const [w] = await db.select().from(schema.waterings).where(eq(schema.waterings.treeId, d.trees[3].id));
    expect(w.offline).toBe(true);
    expect(Math.abs(w.wateredAt.getTime() - twoHoursAgo.getTime())).toBeLessThan(1000);
    // Heure du téléphone dans le futur : refusée, heure serveur
    const r2 = await recordWatering(d.students.aminata, {
      token: d.trees[0].qrToken,
      clientTime: new Date(Date.now() + 5 * 3600_000).toISOString(),
    });
    expect(r2.ok).toBe(true);
    const [w2] = await db.select().from(schema.waterings).where(eq(schema.waterings.treeId, d.trees[0].id));
    expect(Math.abs(w2.wateredAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("photo facultative compressée et enregistrée ; audit écrit", async () => {
    const r = await recordWatering(d.students.aminata, { token: d.trees[0].qrToken, photo: await png() });
    expect(r.ok).toBe(true);
    const [w] = await db.select().from(schema.waterings).where(eq(schema.waterings.treeId, d.trees[0].id));
    expect(w.photo).toMatch(/^waterings\/.+\.webp$/);
    expect(existsSync(path.join(process.env.UPLOAD_DIR!, w.photo!))).toBe(true);
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "watering_create"));
    expect(logs.length).toBe(1);
  });

  it("photo mensuelle : obligatoire, hauteur 10–1500, une seule par mois", async () => {
    const a = d.students.aminata;
    const id = d.trees[0].id;
    expect(await recordMonthlyPhoto(a, { treeId: id, heightCm: "50", photo: null })).toEqual({ ok: false, error: "photo_missing" });
    expect(await recordMonthlyPhoto(a, { treeId: id, heightCm: "5", photo: await png() })).toEqual({ ok: false, error: "height" });
    expect(await recordMonthlyPhoto(d.students.fatou, { treeId: id, heightCm: "50", photo: await png() })).toEqual({ ok: false, error: "not_sponsor" });
    const ok = await recordMonthlyPhoto(a, { treeId: id, heightCm: "52.5", photo: await png() });
    expect(ok.ok).toBe(true);
    expect(await recordMonthlyPhoto(d.students.moussa, { treeId: id, heightCm: "60", photo: await png() })).toEqual({ ok: false, error: "already" });
    // Deux envois simultanés sur un autre arbre : l'index unique ne laisse passer qu'une photo.
    const rs = await Promise.all([1, 2].map(async () => recordMonthlyPhoto(a, { treeId: d.trees[4].id, heightCm: "40", photo: await png() })));
    expect(rs.filter((r) => r.ok).length).toBe(1);
  });
});
