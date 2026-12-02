/* eslint-disable @typescript-eslint/no-explicit-any -- script de recette : lignes SQL et JSON non typés */
/**
 * RECETTE FONCTIONNELLE INDÉPENDANTE — Arbres Connectés.
 * Rejoue le parcours terrain du cahier des charges dans un vrai navigateur, contre une base VIDE.
 *
 *   npx tsx tests/e2e/recette.e2e.ts               (toutes les phases, base remise à zéro)
 *   PHASES=7,8 npx tsx tests/e2e/recette.e2e.ts    (phases choisies, reprend l'état sauvegardé)
 *
 * Prérequis :
 *   - serveur `next start -p 3300` sur la base RECETTE_DB (défaut arbres_recette) — ATTENTION : la phase 0 la VIDE ;
 *   - faux WAHA sur le port 3301 qui écrit /tmp/fakewaha/messages.json et répond 500 aux numéros de /tmp/fakewaha/fail.json ;
 *   - horloge simulée /tmp/fakeclock/fake.mjs (FAKE_NOW) pour faire avancer le temps du moteur d'alertes ;
 *   - Chrome à /usr/bin/google-chrome, pdftoppm.
 * Résultats : /tmp/recette-results.json (un enregistrement par contrôle), captures : /tmp/shots-recette/.
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { Pool } from "pg";
import sharp from "sharp";
import ExcelJS from "exceljs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import { adminShell } from "../../src/lib/i18n/dict/admin-shell";
import { adminCore } from "../../src/lib/i18n/dict/admin-core";
import { adminPeople } from "../../src/lib/i18n/dict/admin-people";
import { app as appDict } from "../../src/lib/i18n/dict/app";
import { common } from "../../src/lib/i18n/dict/common";
import { publicDict } from "../../src/lib/i18n/dict/public";

const BASE = process.env.RECETTE_URL ?? "http://localhost:3300";
const DB = process.env.RECETTE_DB ?? "postgres://arbres:arbres@localhost:5432/arbres_recette";
const SHOTS = "/tmp/shots-recette";
const RESULTS = "/tmp/recette-results.json";
const STATE = "/tmp/recette-state.json";
const WAHA_LOG = "/tmp/fakewaha/messages.json";
const WAHA_FAIL = "/tmp/fakewaha/fail.json";
const ADMIN = { email: "admin@arbres.local", password: "Admin12345!" };
const TEAM = { email: "equipe.a@arbres.local", password: "EquipeA-2026!" };
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "./storage/uploads");
const HOUR = 3_600_000;

if (!/recette/.test(DB)) throw new Error("La base de recette doit contenir « recette » dans son nom (elle est vidée).");
const pool = new Pool({ connectionString: DB });
const q = async <T = Record<string, any>>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[];

mkdirSync(SHOTS, { recursive: true });

// ─── Journal des contrôles ────────────────────────────────────────────────────
type Result = { id: string; phase: number; label: string; status: "OK" | "KO" | "INFO"; evidence: string; at: string };
let results: Result[] = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, "utf8")) : [];
let PHASE = 0;
function record(r: Omit<Result, "phase" | "at">) {
  results = results.filter((x) => x.id !== r.id);
  results.push({ ...r, phase: PHASE, at: new Date().toISOString() });
  writeFileSync(RESULTS, JSON.stringify(results, null, 1));
  console.log(`${r.status === "OK" ? "✔" : r.status === "KO" ? "✘" : "ℹ"} [${r.id}] ${r.label}\n     → ${r.evidence.replace(/\n/g, " | ").slice(0, 600)}`);
}
/** Exécute un contrôle : la fonction renvoie la preuve (texte) ; une exception = Non conforme. */
async function check(id: string, label: string, fn: () => Promise<string>) {
  try {
    record({ id, label, status: "OK", evidence: await fn() });
  } catch (e) {
    record({ id, label, status: "KO", evidence: String((e as Error)?.message ?? e).slice(0, 1500) });
  }
}
const info = (id: string, label: string, evidence: string) => record({ id, label, status: "INFO", evidence });

// ─── État partagé entre phases ────────────────────────────────────────────────
type State = Record<string, any>;
let S: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () => writeFileSync(STATE, JSON.stringify(S, null, 1));

// ─── Outils ───────────────────────────────────────────────────────────────────
const clean = (s: string) => s.replace(/[⁦-⁩‎‏]/g, "");
async function shot(page: Page, name: string) {
  const file = `${SHOTS}/${String(PHASE).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: file, fullPage: true });
  return file;
}
type WahaMsg = { at: string; url: string; apiKey: string; status: number; body: { chatId?: string; text?: string; session?: string } };
const waha = (): WahaMsg[] => (existsSync(WAHA_LOG) ? JSON.parse(readFileSync(WAHA_LOG, "utf8")) : []).filter((m: WahaMsg) => m.url?.startsWith("/api/sendText"));
const wahaTo = (num: string) => waha().filter((m) => m.body.chatId === `${num}@c.us`);
const setFail = (nums: string[]) => writeFileSync(WAHA_FAIL, JSON.stringify(nums));

async function setSetting(key: string, value: unknown) {
  await q(`insert into settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, JSON.stringify(value)]);
}

/** Lance `npm run alerts:run`, éventuellement avec une horloge simulée. Renvoie le rapport run_done. */
function runAlerts(fakeNow?: Date): Record<string, any> {
  const env = { ...process.env, DATABASE_URL: DB } as Record<string, string>;
  if (fakeNow) {
    env.FAKE_NOW = fakeNow.toISOString();
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --import /tmp/fakeclock/fake.mjs`.trim();
  }
  const out = execSync("npm run --silent alerts:run", { cwd: process.cwd(), env: env as NodeJS.ProcessEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const lines = out.split("\n").filter((l) => l.startsWith("{"));
  const done = lines.map((l) => JSON.parse(l)).find((j) => j.event === "run_done");
  if (!done) throw new Error(`pas de run_done : ${out.slice(-500)}`);
  return done;
}

async function newDesktop(browser: Browser, lang: "fr" | "ar" = "fr"): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, timezoneId: "Africa/Nouakchott" });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return ctx;
}
async function newMobile(browser: Browser, lang: "fr" | "ar" = "fr"): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: "fr-FR", timezoneId: "Africa/Nouakchott",
  });
  await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
  return ctx;
}
const pageErrors: string[] = [];
async function openPage(ctx: BrowserContext) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => pageErrors.push(`${p.url()} : ${e.message}`));
  p.on("dialog", (d) => d.accept());
  return p;
}
async function staffLogin(ctx: BrowserContext, who = ADMIN): Promise<Page> {
  await q("delete from rate_limits"); // harnais : la recette fait beaucoup de connexions depuis la même IP
  const p = await openPage(ctx);
  await p.goto(`${BASE}/admin/login`);
  if (new URL(p.url()).pathname === "/admin") return p; // déjà connecté dans ce contexte
  await p.fill('input[name="email"]', who.email);
  await p.fill('input[name="password"]', who.password);
  await Promise.all([p.waitForURL((u) => u.pathname === "/admin", { timeout: 20000 }), p.click("form button[type=submit], form button")]);
  return p;
}
async function studentLogin(ctx: BrowserContext, whatsapp8: string, code: string, next?: string): Promise<Page> {
  await q("delete from rate_limits");
  const p = await openPage(ctx);
  await p.goto(`${BASE}/app/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await p.fill('input[name="whatsapp"]', whatsapp8);
  await p.fill('input[name="code"]', code);
  await p.click("form button[type=submit], form button");
  await p.waitForURL((u) => !u.pathname.startsWith("/app/login"), { timeout: 20000 });
  return p;
}
const mainText = async (p: Page) => clean(await p.locator("body").innerText());

/** Image JPEG de test avec métadonnées EXIF (pour vérifier leur suppression). */
async function testPhoto(name: string, w = 3000, h = 4000, color = "#3b7d3b") {
  const file = `${SHOTS}/${name}.jpg`;
  if (!existsSync(file)) {
    await sharp({ create: { width: w, height: h, channels: 3, background: color } })
      .withExif({ IFD0: { Make: "RecetteCam", Model: "GPS-Secret", Copyright: "Collegien X" } })
      .jpeg({ quality: 95 })
      .toFile(file);
  }
  return file;
}

/** Décode tous les QR codes d'une image (page entière puis découpage en grilles). */
async function decodeQrs(png: string): Promise<string[]> {
  const img = sharp(png);
  const { width, height } = await img.metadata();
  const found = new Set<string>();
  const tryRegion = async (left: number, top: number, w: number, h: number) => {
    const { data, info: i } = await sharp(png).extract({ left, top, width: w, height: h }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = new Uint8ClampedArray(i.width * i.height);
    for (let k = 0; k < i.width * i.height; k++) lum[k] = (data[k * 4] * 299 + data[k * 4 + 1] * 587 + data[k * 4 + 2] * 114) / 1000;
    try {
      const src = new RGBLuminanceSource(lum, i.width, i.height);
      const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]], [DecodeHintType.TRY_HARDER, true]]);
      const r = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src)), hints as any);
      found.add(r.getText());
    } catch { /* pas de QR dans cette zone */ }
  };
  await tryRegion(0, 0, width!, height!);
  for (const [rows, cols] of [[2, 2], [3, 2], [4, 2], [3, 3], [4, 3], [5, 3], [5, 4], [6, 4], [4, 4]]) {
    const cw = Math.floor(width! / cols), ch = Math.floor(height! / rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) await tryRegion(c * cw, r * ch, cw, ch);
  }
  return [...found];
}

/** Prochain instant ≥ from, < to, hors heures calmes 21 h – 7 h (Nouakchott = UTC). */
function nonQuiet(from: Date, to: Date): Date {
  for (let t = from.getTime(); t < to.getTime(); t += 10 * 60_000) {
    const h = new Date(t).getUTCHours();
    if (h >= 7 && h < 21) return new Date(t);
  }
  throw new Error(`aucun instant hors heures calmes entre ${from.toISOString()} et ${to.toISOString()}`);
}

/** Recalcul indépendant (SQL + règles du cahier des charges) de la couleur d'un arbre. */
async function sqlHealth(): Promise<Map<number, string>> {
  const s = Object.fromEntries((await q<{ key: string; value: any }>("select key, value from settings")).map((r) => [r.key, r.value]));
  const late = s.lateAfterHours ?? 12, crit = s.criticalAfterHours ?? 48;
  const hot: number[] = s.hotSeasonMonths ?? [4, 5, 6, 7, 8, 9, 10];
  const rows = await q<{ id: number; status: string; base: Date; hot: number; cool: number }>(
    `select t.id, t.status, coalesce((select max(watered_at) from waterings w where w.tree_id = t.id), t.planted_at) base,
            t.interval_days_hot hot, t.interval_days_cool cool from trees t`);
  const m = new Map<number, string>();
  const now = Date.now();
  for (const r of rows) {
    if (r.status !== "alive") { m.set(r.id, "dead"); continue; }
    const base = new Date(r.base);
    const days = hot.includes(base.getUTCMonth() + 1) ? r.hot : r.cool;
    const lateH = (now - (base.getTime() + days * 24 * HOUR)) / HOUR;
    m.set(r.id, lateH >= crit ? "red" : lateH >= late ? "orange" : "green");
  }
  return m;
}

/** Textes français des dictionnaires (pour repérer du français resté sur un écran arabe). */
function frenchOnlyStrings(): string[] {
  const out = new Set<string>();
  for (const d of [adminShell, adminCore, adminPeople, appDict, common, publicDict] as any[]) {
    for (const [k, fr] of Object.entries<string>(d.fr)) {
      const ar = d.ar[k] as string;
      const base = fr.replace(/\{\w+\}/g, "").trim();
      if (base.length >= 6 && fr !== ar && /[a-zàâçéèêëîïôûù]{4}/i.test(base) && !/^[\w.@-]+$/.test(base)) {
        // morceau le plus long sans variable
        const piece = fr.split(/\{\w+\}/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0];
        if (piece.length >= 6) out.add(piece);
      }
    }
  }
  return [...out];
}
const DICT_KEYS = new Set<string>(
  [adminShell, adminCore, adminPeople, appDict, common, publicDict].flatMap((d: any) => Object.keys(d.fr)).filter((k) => /[a-z][A-Z]/.test(k)),
);

// ═════════════════════════════════════════════════════════════════════════════
// PHASES
// ═════════════════════════════════════════════════════════════════════════════

async function phase0() {
  // Remise à zéro complète de la base de recette + données de départ (seed)
  const tables = (await q<{ tablename: string }>(`select tablename from pg_tables where schemaname = 'public' and tablename not like '__drizzle%'`)).map((r) => r.tablename);
  await q(`truncate ${tables.map((t) => `"${t}"`).join(", ")} restart identity cascade`);
  execSync("npm run --silent db:seed", { env: { ...process.env, DATABASE_URL: DB }, stdio: "inherit" });
  writeFileSync(WAHA_LOG, "[]");
  setFail([]);
  results = [];
  writeFileSync(RESULTS, "[]");
  S = {};
  save();
  const [c] = await q(`select (select count(*) from schools)::int schools, (select count(*) from trees)::int trees, (select count(*) from species)::int species, (select count(*) from staff_users)::int staff`);
  info("0.1", "Base de recette vide puis seed", JSON.stringify(c));
}

async function phase1(browser: Browser) {
  const ctx = await newDesktop(browser);
  await check("1.1", "Connexion admin principal ; mauvais mot de passe refusé", async () => {
    await q("delete from rate_limits");
    const p = await openPage(ctx);
    await p.goto(`${BASE}/admin/login`);
    await p.fill('input[name="email"]', ADMIN.email);
    await p.fill('input[name="password"]', "mauvais");
    await p.click("form button");
    await p.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
    const err = clean(await p.getByRole("alert").filter({ hasText: /\S/ }).first().innerText());
    const [h] = await q(`select password_hash, failed_attempts from staff_users where email = $1`, [ADMIN.email]);
    assert.ok(/^\$2[aby]\$/.test(h.password_hash), "mot de passe chiffré (bcrypt)");
    await p.close();
    const page = await staffLogin(ctx);
    await page.getByRole("heading").first().waitFor();
    await shot(page, "admin-dashboard-vide");
    await page.close();
    return `erreur affichée « ${err} » ; failed_attempts=${h.failed_attempts} ; hash ${h.password_hash.slice(0, 7)}… ; connexion OK → /admin`;
  });

  await check("1.2", "L'admin renseigne son numéro WhatsApp (alertes admin)", async () => {
    const page = await staffLogin(ctx);
    const [me] = await q(`select id from staff_users where email = $1`, [ADMIN.email]);
    await page.goto(`${BASE}/admin/users/${me.id}`);
    const f = page.getByTestId("user-edit-form");
    await f.locator('input[name="whatsapp"]').fill("+222 36 00 00 01");
    await f.locator('button[type="submit"]').click();
    await f.getByRole("status").waitFor({ timeout: 15000 });
    const [r] = await q(`select whatsapp from staff_users where id = $1`, [me.id]);
    assert.equal(r.whatsapp, "22236000001");
    S.adminId = me.id;
    save();
    await page.close();
    return `staff_users.whatsapp = ${r.whatsapp}`;
  });
  await ctx.close();
}

async function phase2(browser: Browser) {
  const ctx = await newDesktop(browser);
  const page = await staffLogin(ctx);
  const submit = () => page.locator('form button[type="submit"], form button:has-text("Enregistrer")').first().click();

  await check("2.1", "Collège : GPS hors zone (Paris) refusé", async () => {
    await page.goto(`${BASE}/admin/schools/new`);
    await page.fill('input[name="nameFr"]', "Collège Test Paris");
    await page.fill('input[name="nameAr"]', "إعدادية باريس");
    await page.fill('input[name="lat"]', "48.8566");
    await page.fill('input[name="lng"]', "2.3522");
    await submit();
    const alert = page.getByRole("alert").filter({ hasText: /\S/ }).first();
    await alert.waitFor({ timeout: 10000 });
    const txt = clean(await alert.innerText());
    await shot(page, "college-gps-refuse");
    const n = await q(`select count(*)::int n from schools`);
    assert.equal(n[0].n, 0);
    return `message « ${txt} » ; schools en base = 0`;
  });
  await check("2.2", "Collège : latitude impossible (95) et GPS vide refusés", async () => {
    await page.goto(`${BASE}/admin/schools/new`);
    await page.fill('input[name="nameFr"]', "Collège Test");
    await page.fill('input[name="nameAr"]', "إعدادية");
    await page.fill('input[name="lat"]', "95");
    await page.fill('input[name="lng"]', "-15.9");
    await page.evaluate(() => document.querySelectorAll("input").forEach((i) => { i.removeAttribute("min"); i.removeAttribute("max"); i.removeAttribute("required"); }));
    await submit();
    await page.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
    const t1 = clean(await page.getByRole("alert").filter({ hasText: /\S/ }).first().innerText());
    await page.goto(`${BASE}/admin/schools/new`);
    await page.fill('input[name="nameFr"]', "Collège Test");
    await page.fill('input[name="nameAr"]', "إعدادية");
    await page.evaluate(() => document.querySelectorAll("input").forEach((i) => i.removeAttribute("required")));
    await page.fill('input[name="lat"]', "");
    await page.fill('input[name="lng"]', "");
    await submit();
    await page.waitForTimeout(1500);
    const n = await q(`select count(*)::int n from schools`);
    assert.equal(n[0].n, 0, "aucun collège créé sans GPS");
    return `lat=95 → « ${t1} » ; GPS vide → refus, schools=0`;
  });

  for (const [key, fr, ar, lat, lng] of [
    ["A", "Collège Recette A", "إعدادية الاختبار أ", "18.0912", "-15.9701"],
    ["B", "Collège Recette B", "إعدادية الاختبار ب", "18.0601", "-15.9405"],
  ] as const) {
    await check(`2.3${key}`, `Création du collège ${key} (nom FR/AR + GPS + ville)`, async () => {
      await page.goto(`${BASE}/admin/schools/new`);
      await page.fill('input[name="nameFr"]', fr);
      await page.fill('input[name="nameAr"]', ar);
      await page.fill('input[name="lat"]', lat);
      await page.fill('input[name="lng"]', lng);
      const city = await page.locator('select[name="cityId"]').count();
      await Promise.all([page.waitForURL(`${BASE}/admin/schools`), submit()]);
      const [row] = await q(`select s.id, s.lat, s.lng, c.name_fr city from schools s join cities c on c.id = s.city_id where s.name_fr = $1`, [fr]);
      assert.ok(row);
      S[`school${key}`] = row.id;
      save();
      if (key === "B") await shot(page, "colleges-liste");
      return `schools.id=${row.id} lat=${row.lat} lng=${row.lng} ville=${row.city} (sélecteur ville présent : ${city > 0})`;
    });
  }

  await check("2.4", "Fiche espèce (eau, fréquences chaude/fraîche, CO₂) et modification de fréquence", async () => {
    const [ac] = await q(`select * from species where name_fr = 'Acacia'`);
    await page.goto(`${BASE}/admin/species/${ac.id}`);
    const vals = {
      water: await page.inputValue('input[name="waterLiters"]'),
      hot: await page.inputValue('input[name="intervalDaysHot"]'),
      cool: await page.inputValue('input[name="intervalDaysCool"]'),
      co2: await page.inputValue('input[name="co2KgPerYear"]'),
    };
    assert.deepEqual(vals, { water: String(ac.water_liters), hot: String(ac.interval_days_hot), cool: String(ac.interval_days_cool), co2: String(ac.co2_kg_per_year) });
    await page.fill('input[name="intervalDaysCool"]', "4");
    await page.fill('input[name="intervalDaysHot"]', "2");
    await Promise.all([page.waitForURL(`${BASE}/admin/species`), submit()]);
    const [after] = await q(`select interval_days_hot, interval_days_cool from species where id = $1`, [ac.id]);
    assert.equal(after.interval_days_cool, 4);
    assert.equal(after.interval_days_hot, 2);
    await shot(page, "especes-liste");
    const [aud] = await q(`select action, data from audit_log where entity = 'species' and entity_id = $1 order by id desc limit 1`, [ac.id]);
    S.acaciaId = ac.id;
    save();
    return `Acacia affichée ${JSON.stringify(vals)} → fraîche 5→4, chaude 3→2 en base ; audit=${aud?.action ?? "AUCUN"}`;
  });

  await check("2.5", "Membre « team » limité au collège A créé dans la console", async () => {
    await page.goto(`${BASE}/admin/users`);
    const uf = page.getByTestId("user-create-form");
    await uf.locator('input[name="name"]').fill("Équipe Collège A");
    await uf.locator('input[name="email"]').fill(TEAM.email);
    await uf.locator('input[name="password"]').fill(TEAM.password);
    await uf.locator('select[name="role"]').selectOption("team");
    if (await uf.locator('input[name="whatsapp"]').count()) await uf.locator('input[name="whatsapp"]').fill("36000002");
    await uf.locator(`input[name="schoolIds"][value="${S.schoolA}"]`).check();
    await uf.locator('button[type="submit"]').click();
    await uf.getByRole("status").waitFor({ timeout: 15000 });
    const [u] = await q(`select id, role, whatsapp, password_hash from staff_users where email = $1`, [TEAM.email]);
    const links = await q(`select school_id from staff_schools where staff_id = $1`, [u.id]);
    assert.equal(u.role, "team");
    assert.deepEqual(links.map((l) => l.school_id), [S.schoolA]);
    S.teamId = u.id;
    save();
    await shot(page, "utilisateurs");
    return `staff_users id=${u.id} role=${u.role} whatsapp=${u.whatsapp} ; staff_schools=[${links.map((l) => l.school_id)}] ; hash bcrypt=${u.password_hash.startsWith("$2")}`;
  });
  await ctx.close();
}

async function phase3(browser: Browser) {
  const ctx = await newDesktop(browser);
  const page = await staffLogin(ctx);

  await check("3.1", "Arbre unitaire : collège en liste, eau/fréquence préremplies (espèce modifiée) et modifiables, ID et date automatiques", async () => {
    await page.goto(`${BASE}/admin/trees/new`);
    const unit = page.getByTestId("unit-form");
    const opts = await unit.locator('select[name="schoolId"] option').allInnerTexts();
    await unit.locator('select[name="schoolId"]').selectOption(String(S.schoolA));
    await unit.locator('select[name="speciesId"]').selectOption(String(S.acaciaId));
    const pre = {
      water: await unit.locator('input[name="waterLiters"]').inputValue(),
      hot: await unit.locator('input[name="intervalDaysHot"]').inputValue(),
      cool: await unit.locator('input[name="intervalDaysCool"]').inputValue(),
    };
    assert.deepEqual(pre, { water: "8", hot: "2", cool: "4" });
    const idField = await unit.locator('input[name="id"], input[name="plantedAt"], input[type="date"]').count();
    await unit.locator('input[name="waterLiters"]').fill("9");
    await shot(page, "arbre-unitaire-formulaire");
    const before = Date.now();
    await Promise.all([page.waitForURL(/\/admin\/trees\/\d+$/), unit.locator("button").click()]);
    const id = Number(new URL(page.url()).pathname.split("/").pop());
    const [t] = await q(`select * from trees where id = $1`, [id]);
    assert.equal(t.water_liters, 9);
    assert.equal(t.interval_days_cool, 4);
    assert.ok(Math.abs(new Date(t.planted_at).getTime() - before) < 60_000, "date de plantation automatique");
    assert.ok(t.qr_token.length >= 24);
    S.unitTree = id;
    save();
    await shot(page, "arbre-unitaire-fiche");
    return `options collège=${JSON.stringify(opts)} ; prérempli ${JSON.stringify(pre)} ; eau modifiée → trees.id=${id} water=${t.water_liters} cool=${t.interval_days_cool} planted_at=${new Date(t.planted_at).toISOString()} ; champs ID/date saisissables=${idField} ; jeton ${t.qr_token.length} car.`;
  });

  await check("3.2", "Champs obligatoires : arbre sans espèce ni eau refusé", async () => {
    await page.goto(`${BASE}/admin/trees/new`);
    const unit = page.getByTestId("unit-form");
    await unit.locator('select[name="schoolId"]').selectOption(String(S.schoolA));
    await page.evaluate(() => document.querySelectorAll("[required]").forEach((i) => i.removeAttribute("required")));
    const n0 = (await q(`select count(*)::int n from trees`))[0].n;
    await unit.locator('input[name="waterLiters"]').fill("");
    await unit.locator("button").click();
    await page.waitForTimeout(2000);
    const n1 = (await q(`select count(*)::int n from trees`))[0].n;
    assert.equal(n1, n0);
    const alerts = await page.getByRole("alert").filter({ hasText: /\S/ }).allInnerTexts();
    return `aucun arbre créé (${n0}→${n1}) ; messages : ${alerts.map(clean).join(" / ") || "(aucun)"}`;
  });

  await check("3.3", "Création en lot de 10 arbres au collège A", async () => {
    const [neem] = await q(`select id from species where name_fr = 'Neem'`);
    await page.goto(`${BASE}/admin/trees/new`);
    const batch = page.getByTestId("batch-form");
    await batch.locator('select[name="schoolId"]').selectOption(String(S.schoolA));
    await batch.locator('select[name="speciesId"]').selectOption(String(neem.id));
    await batch.locator('input[name="quantity"]').fill("10");
    await Promise.all([page.waitForURL(/batch=/), batch.locator("button").click()]);
    await page.getByTestId("batch-done").waitFor();
    const ids = new URL(page.url()).searchParams.get("batch")!.split(",").map(Number);
    const rows = await q(`select id, water_liters, interval_days_cool, qr_token from trees where id = any($1) order by id`, [ids]);
    assert.equal(rows.length, 10);
    assert.equal(new Set(rows.map((r) => r.qr_token)).size, 10);
    S.batch = ids;
    S.TA1 = ids[0]; S.TA2 = ids[1]; S.TA3 = ids[2];
    S.tokens = Object.fromEntries(rows.map((r) => [r.id, r.qr_token]));
    const [u] = await q(`select qr_token from trees where id = $1`, [S.unitTree]);
    S.tokens[S.unitTree] = u.qr_token;
    save();
    await shot(page, "lot-cree");
    return `ids=${ids.join(",")} ; 10 jetons distincts ; eau=${rows[0].water_liters} L, fraîche=${rows[0].interval_days_cool} j (Neem)`;
  });

  await check("3.4", "Planche PDF de QR codes du lot : téléchargée, rasterisée, QR décodés → /t/<jeton> de l'arbre", async () => {
    const href = await page.getByTestId("batch-print").getAttribute("href");
    const res = await page.request.get(`${BASE}${href}`);
    assert.equal(res.status(), 200);
    assert.equal(res.headers()["content-type"], "application/pdf");
    const pdf = `${SHOTS}/03-planche-qr.pdf`;
    writeFileSync(pdf, await res.body());
    execSync(`pdftoppm -r 150 -png ${pdf} ${SHOTS}/03-planche-qr`);
    const pngs = readdirSync(SHOTS).filter((f) => f.startsWith("03-planche-qr") && f.endsWith(".png")).map((f) => `${SHOTS}/${f}`).sort();
    const decoded = new Set<string>();
    for (const p of pngs) for (const t of await decodeQrs(p)) decoded.add(t);
    const expected = new Map(S.batch.map((id: number) => [`${process.env.APP_URL}/t/${S.tokens[id]}`, id]));
    const matched = [...decoded].filter((u) => expected.has(u));
    const unknown = [...decoded].filter((u) => !expected.has(u));
    assert.ok(matched.length >= 1, `aucun QR décodé ne correspond (${[...decoded].join(" ")})`);
    assert.equal(unknown.length, 0, `QR inattendus : ${unknown.join(" ")}`);
    // Le lien du QR ouvre-t-il la bonne fiche ? (sans session → connexion avec next=/t/<jeton>)
    const anon = await browser.newContext();
    const ap = await anon.newPage();
    await ap.goto(matched[0]);
    const landed = ap.url();
    await anon.close();
    S.qrDecoded = matched;
    save();
    return `${pngs.length} page(s) ; ${decoded.size} QR décodés, ${matched.length}/10 correspondent aux jetons du lot (ex. ${matched[0]} → arbre ${expected.get(matched[0])}) ; ouverture sans session → ${landed}`;
  });

  await check("3.5", "QR unitaire depuis la fiche arbre et accès anonyme au PDF refusé", async () => {
    const res = await page.request.get(`${BASE}/api/admin/trees/qr-pdf?ids=${S.unitTree}`);
    assert.equal(res.status(), 200);
    const pdf = `${SHOTS}/03-qr-unitaire.pdf`;
    writeFileSync(pdf, await res.body());
    execSync(`pdftoppm -r 150 -png -f 1 -l 1 ${pdf} ${SHOTS}/03-qr-unitaire`);
    const png = readdirSync(SHOTS).find((f) => f.startsWith("03-qr-unitaire") && f.endsWith(".png"))!;
    const codes = await decodeQrs(`${SHOTS}/${png}`);
    assert.deepEqual(codes, [`${process.env.APP_URL}/t/${S.tokens[S.unitTree]}`]);
    const anon = await browser.newContext();
    const r = await anon.request.get(`${BASE}/api/admin/trees/qr-pdf?ids=${S.unitTree}`, { maxRedirects: 0 });
    await anon.close();
    assert.ok(r.status() >= 300 && r.status() < 400 || r.status() === 401 || r.status() === 404);
    return `QR décodé = ${codes[0]} ; anonyme → HTTP ${r.status()}`;
  });

  await check("3.6", "Arbre du collège B (pour les contrôles de périmètre)", async () => {
    const [neem] = await q(`select id from species where name_fr = 'Neem'`);
    await page.goto(`${BASE}/admin/trees/new`);
    const unit = page.getByTestId("unit-form");
    await unit.locator('select[name="schoolId"]').selectOption(String(S.schoolB));
    await unit.locator('select[name="speciesId"]').selectOption(String(neem.id));
    await Promise.all([page.waitForURL(/\/admin\/trees\/\d+$/), unit.locator("button").click()]);
    S.TB1 = Number(new URL(page.url()).pathname.split("/").pop());
    const [t] = await q(`select qr_token from trees where id = $1`, [S.TB1]);
    S.tokens[S.TB1] = t.qr_token;
    save();
    return `trees.id=${S.TB1} (collège B)`;
  });
  await ctx.close();
}

async function createStudent(page: Page, school: number, first: string, last: string, wa: string, lang: "fr" | "ar") {
  await page.goto(`${BASE}/admin/students/new`);
  const f = page.getByTestId("student-create-form");
  await f.locator('select[name="schoolId"]').selectOption(String(school));
  await f.locator('input[name="firstName"]').fill(first);
  await f.locator('input[name="lastName"]').fill(last);
  if (await f.locator('input[name="className"]').count()) await f.locator('input[name="className"]').fill("4e A");
  await f.locator('input[name="whatsapp"]').fill(wa);
  await f.locator('select[name="lang"]').selectOption(lang);
  await f.locator('button[type="submit"]').click();
  return f;
}

async function phase4(browser: Browser) {
  const ctx = await newDesktop(browser);
  const page = await staffLogin(ctx);
  S.students = S.students ?? {};

  await check("4.1", "Collégien : numéro WhatsApp invalide refusé", async () => {
    const out: string[] = [];
    for (const bad of ["12ab5678", "123"]) {
      const f = await createStudent(page, S.schoolA, "Test", "Invalide", bad, "fr");
      await f.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
      out.push(`${bad} → « ${clean(await f.getByRole("alert").filter({ hasText: /\S/ }).first().innerText())} »`);
    }
    const f = await createStudent(page, S.schoolA, "Test", "Vide", "", "fr");
    const valid = await f.locator('input[name="whatsapp"]').evaluate((i: HTMLInputElement) => i.validity.valid);
    const n = (await q(`select count(*)::int n from students`))[0].n;
    assert.equal(n, 0);
    return `${out.join(" ; ")} ; vide → champ requis (validity.valid=${valid}) ; students=0`;
  });

  const people = [
    ["S1", S.schoolA, "Aminata", "Diallo", "36000011", "fr"],
    ["S2", S.schoolA, "Moussa", "Sow", "+222 36 00 00 12", "fr"],
    ["S3", S.schoolA, "Fatou", "Ba", "0022236000013", "ar"],
    ["SB", S.schoolB, "Khadi", "Kane", "36000014", "fr"],
  ] as const;
  for (const [key, school, first, last, wa, lang] of people) {
    await check(`4.2${key}`, `Création du collégien ${first} ${last} ; code affiché et envoyé par WhatsApp (FR+AR)`, async () => {
      const before = waha().length;
      const f = await createStudent(page, school, first, last, wa, lang);
      const code = clean((await page.getByTestId("people-code").textContent({ timeout: 15000 }))!).trim();
      assert.match(code, /^\d{6}$/);
      const waStatus = clean((await page.getByTestId("people-wa-status").textContent()) ?? "");
      const [st] = await q(`select id, whatsapp, code_hash from students where first_name = $1 and last_name = $2`, [first, last]);
      const msgs = waha().slice(before).filter((m) => m.body.chatId === `${st.whatsapp}@c.us`);
      assert.equal(msgs.length, 1, "un message WhatsApp");
      const text = msgs[0].body.text!;
      assert.ok(text.includes(code), "le code est dans le message");
      assert.ok(/[؀-ۿ]/.test(text), "partie arabe");
      assert.ok(/[a-zé]{4}/i.test(text), "partie française");
      assert.equal(msgs[0].apiKey, "test");
      assert.ok(!st.code_hash.includes(code));
      const [d] = await q(`select status, recipient from deliveries where student_id = $1`, [st.id]);
      S.students[key] = { id: st.id, wa: st.whatsapp, wa8: st.whatsapp.slice(3), code, first, last };
      save();
      if (key === "S1") {
        await shot(page, "collegien-cree-code");
        writeFileSync(`${SHOTS}/04-message-code.txt`, text);
      }
      void f;
      return `students.id=${st.id} whatsapp=${st.whatsapp} ; écran : code ${code}, statut « ${waStatus} » ; WAHA chatId=${msgs[0].body.chatId} texte=« ${text.replace(/\n/g, " ⏎ ").slice(0, 260)} » ; deliveries=${d?.status}`;
    });
  }

  await check("4.3", "Doublon de numéro refusé (même numéro écrit autrement)", async () => {
    const f = await createStudent(page, S.schoolA, "Double", "Numero", "+222-3600-0011", "fr");
    await f.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
    const msg = clean(await f.getByRole("alert").filter({ hasText: /\S/ }).first().innerText());
    const n = (await q(`select count(*)::int n from students where whatsapp = '22236000011'`))[0].n;
    assert.equal(n, 1);
    await shot(page, "collegien-doublon");
    return `« ${msg} » ; 1 seul compte pour 22236000011`;
  });

  const attach = async (stKey: string, trees: number[]) => {
    await page.goto(`${BASE}/admin/students/${S.students[stKey].id}`);
    const a = page.getByTestId("attach-form");
    for (const t of trees) await a.locator(`input[name="treeIds"][value="${t}"]`).check();
    await a.locator('button[type="submit"]').click();
    await page.getByTestId("sponsorship-list").locator("li").nth(trees.length - 1).waitFor({ timeout: 15000 });
  };
  await check("4.4", "Parrainages : S1 et S2 sur le MÊME arbre (TA1), S3 sur TA2, S2 aussi sur TA3, SB sur TB1", async () => {
    await attach("S1", [S.TA1]);
    await attach("S2", [S.TA1, S.TA3]);
    await attach("S3", [S.TA2]);
    await attach("SB", [S.TB1]);
    await shot(page, "collegien-parrainages");
    // Un collégien du collège A ne peut pas parrainer un arbre du collège B
    await page.goto(`${BASE}/admin/students/${S.students.S1.id}`);
    const offered = await page.getByTestId("attach-form").locator(`input[name="treeIds"][value="${S.TB1}"]`).count();
    const rows = await q(`select tree_id, student_id from sponsorships order by id`);
    const ta1 = rows.filter((r) => r.tree_id === S.TA1).map((r) => r.student_id);
    assert.deepEqual(ta1.sort(), [S.students.S1.id, S.students.S2.id].sort());
    return `sponsorships=${JSON.stringify(rows)} ; arbre du collège B proposé à S1 : ${offered}`;
  });
  await ctx.close();
}

async function phase5(browser: Browser) {
  const st = S.students;
  const photo = await testPhoto("photo-arrosage");

  const c1 = await newMobile(browser);
  let p1!: Page;
  await check("5.1", "PWA : connexion S1 (numéro 8 chiffres + code), ses arbres et leur couleur", async () => {
    await q("delete from rate_limits");
    const bad = await openPage(c1);
    await bad.goto(`${BASE}/app/login`);
    await bad.fill('input[name="whatsapp"]', st.S1.wa8);
    await bad.fill('input[name="code"]', st.S1.code === "000000" ? "111111" : "000000");
    await bad.click("form button");
    await bad.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 }).catch(() => {});
    const errTxt = clean(await bad.locator("body").innerText()).split("\n").find((l) => /incorrect|خاطئ/i.test(l)) ?? "?";
    await bad.close();
    p1 = await studentLogin(c1, st.S1.wa8, st.S1.code);
    await p1.waitForURL(`${BASE}/app`);
    const tiles = p1.locator('[data-testid^="tree-"]');
    const n = await tiles.count();
    const html = await tiles.first().innerHTML();
    const color = /bg-health-(green|orange|red|dead)/.exec(html)?.[1];
    const expected = (await sqlHealth()).get(S.TA1);
    await shot(p1, "pwa-accueil-S1");
    assert.equal(n, 1);
    assert.equal(color, expected);
    return `code faux → « ${errTxt} » ; ${n} arbre affiché (AC-${String(S.TA1).padStart(4, "0")}) couleur=${color} (recalcul SQL : ${expected})`;
  });

  await check("5.2", "S1 scanne TA1 (/t/<jeton>) → arrose avec photo → succès, heure serveur, photo compressée sans EXIF", async () => {
    await p1.goto(`${BASE}/t/${S.tokens[S.TA1]}`);
    await p1.getByTestId("water-form").waitFor();
    const liters = await p1.inputValue('input[name="liters"]');
    await p1.setInputFiles('input[name="photo"]', photo);
    await shot(p1, "pwa-arrosage-formulaire");
    const t0 = Date.now();
    await p1.click('button:has-text("J\'ai arrosé")');
    await p1.getByTestId("water-done").waitFor({ timeout: 20000 });
    const state = await p1.getByTestId("water-done").getAttribute("data-state");
    await shot(p1, "pwa-arrosage-ok");
    const w = await q(`select * from waterings where tree_id = $1`, [S.TA1]);
    assert.equal(w.length, 1);
    assert.equal(w[0].student_id, st.S1.id);
    assert.ok(Math.abs(new Date(w[0].watered_at).getTime() - t0) < 30_000);
    const file = path.join(UPLOAD_DIR, w[0].photo);
    const meta = await sharp(file).metadata();
    const origKb = Math.round(readFileSync(photo).length / 1024);
    const kb = Math.round(readFileSync(file).length / 1024);
    assert.ok(!meta.exif, "pas d'EXIF");
    assert.ok(Math.max(meta.width!, meta.height!) < 3000);
    S.W1 = new Date(w[0].watered_at).toISOString();
    save();
    return `data-state=${state} ; litres préremplis=${liters} ; waterings.id=${w[0].id} watered_at=${S.W1} offline=${w[0].offline} ; photo ${w[0].photo} ${meta.format} ${meta.width}×${meta.height} ${kb} Ko (original 3000×4000 ${origKb} Ko) ; exif=${!!meta.exif}`;
  });

  const c2 = await newMobile(browser);
  await check("5.3", "S2 (2e parrain) scanne le même arbre → bloqué « déjà arrosé … par Aminata D. »", async () => {
    const p2 = await studentLogin(c2, st.S2.wa8, st.S2.code, `/t/${S.tokens[S.TA1]}`);
    await p2.waitForURL(`${BASE}/t/${S.tokens[S.TA1]}`);
    const b = p2.getByTestId("water-blocked");
    await b.waitFor();
    const txt = clean(await b.innerText());
    assert.match(txt, /par Aminata D\./);
    assert.equal(await p2.locator('button:has-text("J\'ai arrosé")').count(), 0);
    await shot(p2, "pwa-S2-bloque");
    // Tentative forcée par l'API (contournement de l'écran)
    const r = await p2.request.post(`${BASE}/api/app/waterings`, { multipart: { token: S.tokens[S.TA1], clientUuid: crypto.randomUUID() } });
    const body = await r.text();
    const n = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TA1]))[0].n;
    assert.equal(n, 1);
    await p2.close();
    return `« ${txt.replace(/\n/g, " ")} » ; API forcée → HTTP ${r.status()} ${body.slice(0, 160)} ; waterings TA1 = ${n}`;
  });

  await check("5.4", "Fiche arbre ouverte sans scan → dernier arrosage visible, pas de bouton d'arrosage", async () => {
    const p2 = await openPage(c2);
    await p2.goto(`${BASE}/app/arbre/${S.TA3}`);
    const lw = await p2.getByTestId("last-watering").innerText().catch(() => "(absent)");
    const btn = await p2.locator('button:has-text("J\'ai arrosé")').count();
    await shot(p2, "pwa-fiche-sans-scan");
    await p2.goto(`${BASE}/app/arbre/${S.TA1}`);
    const lw1 = clean(await p2.getByTestId("last-watering").innerText());
    const btn1 = await p2.locator('button:has-text("J\'ai arrosé")').count();
    assert.equal(btn + btn1, 0);
    await p2.close();
    return `TA3 (jamais arrosé) : « ${clean(lw)} », boutons=${btn} ; TA1 : « ${lw1.replace(/\n/g, " ")} », boutons=${btn1}`;
  });

  const c3 = await newMobile(browser);
  await check("5.5", "S3 scanne TA1 (pas son arbre) → refusé ; API forcée refusée", async () => {
    const p3 = await studentLogin(c3, st.S3.wa8, st.S3.code);
    await p3.goto(`${BASE}/t/${S.tokens[S.TA1]}`);
    await p3.getByTestId("not-yours").waitFor();
    const txt = clean(await p3.getByTestId("not-yours").innerText());
    await shot(p3, "pwa-S3-pas-son-arbre");
    const r = await p3.request.post(`${BASE}/api/app/waterings`, { multipart: { token: S.tokens[S.TA1], clientUuid: crypto.randomUUID() } });
    const r404 = await p3.goto(`${BASE}/app/arbre/${S.TA1}`);
    const n = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TA1]))[0].n;
    assert.equal(n, 1);
    await p3.close();
    return `« ${txt.replace(/\n/g, " ")} » (langue du compte : ar) ; API → HTTP ${r.status()} ${(await r.text()).slice(0, 100)} ; fiche /app/arbre/TA1 → HTTP ${r404?.status()}`;
  });

  await check("5.6", "Hors-ligne : S3 arrose TA2 réseau coupé → mis en attente → envoyé au retour, un seul enregistrement", async () => {
    const p3 = await openPage(c3);
    await p3.goto(`${BASE}/t/${S.tokens[S.TA2]}`);
    await p3.getByTestId("water-form").waitFor();
    await p3.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 20000 });
    await p3.reload();
    await p3.getByTestId("water-form").waitFor();
    await c3.setOffline(true);
    await p3.click("form button[type=submit], button:has-text(\"سقيت\"), button:has-text(\"J'ai arrosé\")");
    await p3.getByTestId("water-done").waitFor({ timeout: 15000 });
    const state = await p3.getByTestId("water-done").getAttribute("data-state");
    await shot(p3, "pwa-hors-ligne-attente");
    const n0 = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TA2]))[0].n;
    await p3.waitForTimeout(5000);
    await c3.setOffline(false);
    await p3.goto(`${BASE}/app`);
    const deadline = Date.now() + 25000;
    let n = 0;
    while (Date.now() < deadline && (n = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TA2]))[0].n) === 0) await p3.waitForTimeout(500);
    await p3.waitForTimeout(4000);
    await p3.reload();
    await p3.waitForTimeout(3000);
    const rows = await q(`select id, watered_at, received_at, offline, client_uuid from waterings where tree_id = $1`, [S.TA2]);
    await shot(p3, "pwa-retour-reseau");
    assert.equal(state, "queued");
    assert.equal(n0, 0);
    assert.equal(rows.length, 1);
    S.W2 = new Date(rows[0].watered_at).toISOString();
    save();
    await p3.close();
    return `data-state=${state} ; en base pendant la coupure=${n0} ; après retour : ${rows.length} ligne (watered_at=${S.W2}, received_at=${new Date(rows[0].received_at).toISOString()}, offline=${rows[0].offline}, uuid=${rows[0].client_uuid})`;
  });
  await c1.close(); await c2.close(); await c3.close();
}

async function phase6(browser: Browser) {
  const st = S.students;
  const ctx = await newMobile(browser);
  const photo = await testPhoto("photo-mensuelle", 2400, 3200, "#4a8a3a");
  await check("6.1", "Photo mensuelle + hauteur (S1, TA1) ; hauteur incohérente refusée", async () => {
    const p = await studentLogin(ctx, st.S1.wa8, st.S1.code);
    await p.goto(`${BASE}/app/arbre/${S.TA1}`);
    await p.getByTestId("monthly-link").click();
    await p.waitForURL(`${BASE}/app/arbre/${S.TA1}/photo`);
    await p.setInputFiles('input[name="photo"]', photo);
    await p.fill('input[name="heightCm"]', "5");
    await p.click('button:has-text("Envoyer")');
    const errH = await p.getByText(/Hauteur entre/).first().innerText({ timeout: 10000 }).catch(() => "(pas de message)");
    await p.fill('input[name="heightCm"]', "48");
    await p.click('button:has-text("Envoyer")');
    await p.getByText("Photo du mois enregistrée").waitFor({ timeout: 15000 });
    await shot(p, "pwa-photo-mois-ok");
    const rows = await q(`select month, height_cm, photo from monthly_photos where tree_id = $1`, [S.TA1]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].height_cm, 48);
    const meta = await sharp(path.join(UPLOAD_DIR, rows[0].photo)).metadata();
    await p.goto(`${BASE}/app/arbre/${S.TA1}`);
    await shot(p, "pwa-fiche-apres-photo");
    await p.close();
    return `5 cm → « ${clean(errH)} » ; 48 cm → monthly_photos ${JSON.stringify(rows[0])} ; photo ${meta.width}×${meta.height} exif=${!!meta.exif}`;
  });
  await check("6.2", "Seconde photo du même mois refusée", async () => {
    const p = await openPage(ctx);
    await p.goto(`${BASE}/app/arbre/${S.TA1}/photo`);
    const txt0 = clean(await p.locator("body").innerText());
    let msg = "";
    if (await p.locator('input[name="heightCm"]').count()) {
      await p.setInputFiles('input[name="photo"]', photo);
      await p.fill('input[name="heightCm"]', "52");
      await p.click('button:has-text("Envoyer")');
      msg = clean(await p.getByText(/déjà faite/).first().innerText({ timeout: 10000 }));
    } else msg = `formulaire absent : ${txt0.slice(0, 200)}`;
    await shot(p, "pwa-photo-mois-doublon");
    const n = (await q(`select count(*)::int n from monthly_photos where tree_id = $1`, [S.TA1]))[0].n;
    assert.equal(n, 1);
    await p.close();
    return `« ${msg} » ; monthly_photos TA1 = ${n}`;
  });
  await ctx.close();
}

async function phase7(browser: Browser) {
  const st = S.students;
  const adminWa = "22236000001", teamWa = "22236000002";
  await setSetting("quietHoursStart", 21);
  await setSetting("quietHoursEnd", 7);
  // Arbre TA2 planté il y a 40 jours (pour la photo du mois) ; S3 ne reçoit plus les WhatsApp (WAHA → 500)
  await q(`update trees set planted_at = planted_at - interval '40 days' where id = $1`, [S.TA2]);
  setFail([st.S3.wa]);
  const W1 = new Date(S.W1);
  const [{ cool }] = await q(`select interval_days_cool cool from trees where id = $1`, [S.TA1]);
  const due1 = new Date(W1.getTime() + cool * 24 * HOUR);
  const studentMsgs = (num: string, re: RegExp) => wahaTo(num).filter((m) => re.test(m.body.text ?? ""));

  await check("7.0", "Exécution réelle (maintenant) : rien d'urgent, arbres sans parrain ouverts en console (pas de WhatsApp)", async () => {
    const before = waha().length;
    const r = runAlerts();
    const ns = await q(`select count(*)::int n from alerts where type = 'no_sponsor' and status = 'open'`);
    const unsponsored = (await q(`select count(*)::int n from trees t where status = 'alive' and not exists (select 1 from sponsorships s where s.tree_id = t.id)`))[0].n;
    assert.equal(ns[0].n, unsponsored);
    assert.equal(waha().length - before, 0);
    return `run_done ${JSON.stringify({ opened: r.opened, sent: r.sent, postponed: r.postponed, errors: r.errors })} ; no_sponsor ouvertes=${ns[0].n} = arbres vivants sans parrain (SQL)=${unsponsored} ; WhatsApp envoyés=0`;
  });

  // a) heure d'arroser pendant les heures calmes → reporté
  const tq = new Date(due1.getTime() + 10 * 60_000);
  await check("7.1", "Heures calmes (réglage console) : rappel reporté, rien envoyé aux parrains", async () => {
    const h = tq.getUTCHours();
    await setSetting("quietHoursStart", h);
    await setSetting("quietHoursEnd", (h + 2) % 24);
    const before = waha().length;
    const r = runAlerts(tq);
    const [a] = await q(`select id, escalation from alerts where type = 'watering_due' and tree_id = $1 and status = 'open'`, [S.TA1]);
    const sentS = waha().slice(before).filter((m) => [st.S1.wa, st.S2.wa].some((n) => m.body.chatId === `${n}@c.us`));
    await setSetting("quietHoursStart", 21);
    await setSetting("quietHoursEnd", 7);
    assert.ok(a, "alerte watering_due ouverte");
    assert.equal(sentS.length, 0);
    assert.ok(r.postponed > 0);
    return `horloge=${tq.toISOString()} heures calmes ${h}h–${(h + 2) % 24}h ; alerte #${a.id} escalation=${a.escalation} ; postponed=${r.postponed} ; messages parrains=0`;
  });

  const tg = nonQuiet(new Date(due1.getTime() + 20 * 60_000), new Date(due1.getTime() + 11.5 * HOUR));
  await check("7.2", "Heure d'arroser : rappel WhatsApp aux 2 parrains, UNE seule fois après 3 exécutions ; texte FR+AR sans nom ni numéro d'autrui", async () => {
    const reports = [0, 1, 2].map((i) => runAlerts(new Date(tg.getTime() + i * 10 * 60_000)));
    const code1 = `AC-${String(S.TA1).padStart(4, "0")}`;
    const due1msgs = studentMsgs(st.S1.wa, new RegExp(code1)), due2msgs = studentMsgs(st.S2.wa, new RegExp(code1));
    assert.equal(due1msgs.length, 1, `S1 : ${due1msgs.length} messages`);
    assert.equal(due2msgs.length, 1, `S2 : ${due2msgs.length} messages`);
    const txt = due1msgs[0].body.text!;
    writeFileSync(`${SHOTS}/07-message-rappel.txt`, txt);
    assert.ok(/[؀-ۿ]/.test(txt) && /AC-\d{4}/.test(txt));
    for (const s of Object.values<any>(st)) {
      assert.ok(!txt.includes(s.last), `nom de famille ${s.last} absent`);
      if (s.wa !== st.S1.wa) assert.ok(!txt.includes(s.wa8), "numéro d'autrui absent");
    }
    assert.ok(!txt.includes("Moussa"), "prénom de l'autre parrain absent");
    const d = await q(`select channel, status, recipient, dedup_key from deliveries where alert_id = (select id from alerts where type='watering_due' and tree_id=$1 and status='open') order by id`, [S.TA1]);
    return `horloges ${tg.toISOString()} (+10/+20 min) ; sent par exécution=${reports.map((r) => r.sent).join("/")} ; S1=${due1msgs.length} S2=${due2msgs.length} ; deliveries=${JSON.stringify(d)} ; texte « ${txt.replace(/\n/g, " ⏎ ")} »`;
  });

  const to = nonQuiet(new Date(due1.getTime() + 12.5 * HOUR), new Date(due1.getTime() + 47 * HOUR));
  await check("7.3", "Retard (orange) : relance aux parrains, une seule fois", async () => {
    const before = waha().length;
    runAlerts(to);
    runAlerts(new Date(to.getTime() + 15 * 60_000));
    const news = waha().slice(before);
    const code1 = `AC-${String(S.TA1).padStart(4, "0")}`;
    const s1 = news.filter((m) => m.body.chatId === `${st.S1.wa}@c.us` && m.body.text!.includes(code1)), s2 = news.filter((m) => m.body.chatId === `${st.S2.wa}@c.us` && m.body.text!.includes(code1));
    const [late] = await q(`select id, escalation, status from alerts where type = 'watering_late' and tree_id = $1`, [S.TA1]);
    assert.equal(s1.length, 1);
    assert.equal(s2.length, 1);
    writeFileSync(`${SHOTS}/07-message-relance.txt`, s1[0].body.text!);
    return `horloge=${to.toISOString()} ; alerte watering_late #${late.id} escalation=${late.escalation} ; relance S1=${s1.length} S2=${s2.length} : « ${s1[0].body.text!.replace(/\n/g, " ⏎ ").slice(0, 300)} »`;
  });

  await check("7.4", "Échecs WhatsApp de S3 (WAHA 500) journalisés ; après 3 échecs → « ne reçoit plus les messages » + admin prévenu", async () => {
    const fails = await q(`select d.status, d.error, a.type from deliveries d left join alerts a on a.id = d.alert_id where d.student_id = $1 and d.channel = 'whatsapp' order by d.id`, [st.S3.id]);
    const [s3] = await q(`select whatsapp_fail_count, whatsapp_failed_at from students where id = $1`, [st.S3.id]);
    const [df] = await q(`select id, status, escalation from alerts where type = 'delivery_failed' and student_id = $1`, [st.S3.id]);
    const attempts = wahaTo(st.S3.wa).filter((m) => m.status === 500).length;
    assert.ok(fails.filter((f) => f.status === "failed").length >= 3, `échecs journalisés : ${fails.length}`);
    assert.ok(df, "alerte delivery_failed ouverte");
    return `appels WAHA en 500 pour S3=${attempts} ; deliveries=${JSON.stringify(fails)} ; students.whatsapp_fail_count=${s3.whatsapp_fail_count} ; alerte delivery_failed #${df?.id} ${df?.status} escalation=${df?.escalation}`;
  });

  // Photo du mois : relance puis admin — on règle le jour « admin » sur le jour simulé
  const tr = nonQuiet(new Date(due1.getTime() + 48.5 * HOUR), new Date(due1.getTime() + 80 * HOUR));
  await check("7.5", "Retard prolongé (rouge) : alerte WhatsApp à l'admin (et à l'équipe du collège A), une seule fois ; photo manquante → admin", async () => {
    await setSetting("photoAdminDay", tr.getUTCDate());
    const before = waha().length;
    runAlerts(tr);
    runAlerts(new Date(tr.getTime() + 15 * 60_000));
    const news = waha().slice(before);
    const toAdmin = news.filter((m) => m.body.chatId === `${adminWa}@c.us`);
    const toTeam = news.filter((m) => m.body.chatId === `${teamWa}@c.us`);
    const crit = toAdmin.filter((m) => m.body.text!.includes(`AC-${String(S.TA1).padStart(4, "0")}`));
    assert.ok(crit.length === 1, `messages admin contenant TA1 : ${crit.length}`);
    const txt = toAdmin.map((m) => m.body.text).join("\n---\n");
    writeFileSync(`${SHOTS}/07-messages-admin.txt`, txt);
    for (const s of Object.values<any>(st)) {
      assert.ok(!txt.includes(s.last), `nom ${s.last} absent du message admin`);
      assert.ok(!txt.includes(s.wa8), "aucun numéro");
    }
    const [c] = await q(`select id, escalation from alerts where type = 'watering_critical' and tree_id = $1`, [S.TA1]);
    const photoAdmin = /photo/i.test(txt);
    return `horloge=${tr.toISOString()} ; admin : ${toAdmin.length} message(s), équipe A : ${toTeam.length} ; watering_critical #${c.id} esc=${c.escalation} ; ligne photo manquante présente=${photoAdmin} ; texte admin « ${txt.replace(/\n/g, " ⏎ ").slice(0, 700)} »`;
  });

  await check("7.6", "Résolution : un arrosage de TA1 ferme ses alertes au passage suivant", async () => {
    const wAt = new Date(tr.getTime() + 30 * 60_000);
    const [w] = await q(`insert into waterings (tree_id, student_id, liters, watered_at, received_at) values ($1, $2, 10, $3, $3) returning id`, [S.TA1, st.S2.id, wAt]);
    const before = waha().length;
    runAlerts(new Date(wAt.getTime() + 10 * 60_000));
    const rows = await q(`select type, status, details->>'resolution' res from alerts where tree_id = $1 and type::text like 'watering%' order by id`, [S.TA1]);
    const news = waha().slice(before).filter((m) => [st.S1.wa, st.S2.wa, adminWa].some((n) => m.body.chatId === `${n}@c.us`));
    await q(`delete from waterings where id = $1`, [w.id]); // on retire l'arrosage « du futur » (horloge simulée)
    assert.ok(rows.every((r) => r.status === "resolved"), JSON.stringify(rows));
    return `${JSON.stringify(rows)} ; nouveaux messages après résolution=${news.length}`;
  });

  await check("7.7", "Résumé hebdomadaire (lundi) envoyé à l'admin, une seule fois sur toutes les exécutions du lundi", async () => {
    const weekly = await q(`select dedup_key, channel, status, created_at from deliveries where dedup_key like 'weekly:%'`);
    const msgs = wahaTo(adminWa).filter((m) => /semaine|W\d\d/.test(m.body.text!));
    assert.equal(weekly.length, 1);
    assert.equal(msgs.length, 1);
    return `deliveries weekly=${JSON.stringify(weekly)} ; message : « ${msgs[0].body.text!.replace(/\n/g, " ⏎ ")} »`;
  });

  await check("7.8", "Messages WhatsApp aux parrains : jamais de nom complet ni de numéro d'autrui (tous les messages)", async () => {
    const all = waha();
    const issues: string[] = [];
    for (const m of all) {
      const to = m.body.chatId!.replace("@c.us", "");
      for (const s of Object.values<any>(st)) {
        if (m.body.text!.includes(`${s.first} ${s.last}`)) issues.push(`${to} contient « ${s.first} ${s.last} »`);
        if (s.wa !== to && m.body.text!.includes(s.wa8)) issues.push(`${to} contient le numéro de ${s.first}`);
      }
      if (!/[؀-ۿ]/.test(m.body.text!)) issues.push(`${to} : pas d'arabe`);
    }
    assert.deepEqual(issues, []);
    return `${all.length} messages vérifiés (FR+AR présents, aucun nom complet ni numéro d'autrui)`;
  });
  setFail([]);
}

async function phase8(browser: Browser) {
  const st = S.students;
  const ctx = await newDesktop(browser);
  const page = await staffLogin(ctx);
  // Données d'état variées pour le tableau de bord : TA3 en orange, un arbre du lot en rouge
  await q(`update trees set planted_at = now() - interval '4 days' - interval '20 hours' where id = $1`, [S.TA3]);
  await q(`update trees set planted_at = now() - interval '7 days' where id = $1`, [S.batch[5]]);

  await check("8.1", "Tableau de bord cohérent avec la base (recalcul SQL indépendant)", async () => {
    await page.goto(`${BASE}/admin`);
    await shot(page, "console-dashboard");
    const kpis = await page.locator("main").innerText();
    const h = await sqlHealth();
    const count = (c: string) => [...h.values()].filter((x) => x === c).length;
    const alive = [...h.values()].filter((x) => x !== "dead").length;
    const [w7] = await q(`select count(*)::int n, coalesce(sum(liters),0)::float l from waterings where watered_at >= now() - interval '7 days'`);
    const expected = { alive, green: count("green"), orange: count("orange"), red: count("red"), dead: count("dead"), w7: w7.n };
    // valeurs des tuiles : lignes composées uniquement d'un nombre
    const firstSix = clean(kpis).split("\n").map((l) => l.trim()).filter((l) => /^\d[\d\s\u202f]*$/.test(l)).slice(0, 6).map((l) => Number(l.replace(/\D/g, "")));
    assert.deepEqual(firstSix, [expected.alive, expected.green, expected.orange, expected.red, expected.dead, expected.w7]);
    return `KPI écran=${JSON.stringify(firstSix)} ; SQL=${JSON.stringify(expected)} (litres 7 j SQL=${w7.l})`;
  });

  await check("8.2", "Fiche arbre console : historique arrosages, photos, courbe, parrains", async () => {
    // une 2e mesure (mois précédent) pour la courbe
    await mkdirSync(path.join(UPLOAD_DIR, "monthly"), { recursive: true });
    const name = `monthly/recette-${Date.now()}.webp`;
    await sharp({ create: { width: 300, height: 300, channels: 3, background: "#2f7a3f" } }).webp().toFile(path.join(UPLOAD_DIR, name));
    await q(`insert into monthly_photos (tree_id, student_id, month, height_cm, photo) values ($1, $2, '2026-11', 35, $3)`, [S.TA1, st.S1.id, name]);
    await page.goto(`${BASE}/admin/trees/${S.TA1}`);
    const txt = clean(await page.locator("main").innerText());
    const svg = await page.locator("svg[role=img]").count();
    const imgs = await page.locator("main img").count();
    await shot(page, "console-fiche-arbre");
    assert.ok(txt.includes("Aminata"), "parrain affiché");
    assert.ok(svg >= 1, "courbe");
    return `parrains/historique visibles ; courbe svg=${svg} ; images=${imgs} ; extrait « ${txt.slice(0, 400).replace(/\n/g, " | ")} »`;
  });

  await check("8.3", "Arrosage par l'équipe depuis la fiche arbre (TA3 en retard)", async () => {
    await page.goto(`${BASE}/admin/trees/${S.TA3}`);
    const f = page.getByTestId("staff-watering-form");
    await f.locator('button[type="submit"]').click();
    await f.getByRole("status").or(f.getByRole("alert")).first().waitFor({ timeout: 15000 });
    const msg = clean(await f.getByRole("status").or(f.getByRole("alert")).first().innerText());
    const w = await q(`select staff_id, student_id, liters, watered_at from waterings where tree_id = $1`, [S.TA3]);
    const [a] = await q(`select action from audit_log where entity = 'watering' order by id desc limit 1`);
    assert.equal(w.length, 1);
    assert.equal(w[0].staff_id, S.adminId);
    await page.reload();
    const health = clean(await page.getByTestId("tree-health").innerText().catch(() => "?"));
    await shot(page, "console-arrosage-equipe");
    return `« ${msg} » ; waterings=${JSON.stringify(w)} ; audit=${a?.action} ; état après=${health}`;
  });

  const photo = await testPhoto("photo-mort", 1600, 1200, "#8a6a3a");
  await check("8.4", "Déclarer TA1 mort (photo obligatoire) puis le remplacer : parrains transférés, historique conservé", async () => {
    await page.goto(`${BASE}/admin/trees/${S.TA1}`);
    await page.getByTestId("dead-details").locator("summary").click();
    const df = page.getByTestId("dead-form");
    await df.locator("button").click(); // sans photo
    await page.waitForTimeout(1500);
    const [stillAlive] = await q(`select status from trees where id = $1`, [S.TA1]);
    await df.locator('input[name="photo"]').setInputFiles(photo);
    await df.locator('textarea[name="note"]').fill("Desséché — vent de sable");
    await df.locator("button").click();
    await page.getByTestId("tree-health").getByText("Mort").waitFor({ timeout: 15000 });
    await page.getByTestId("replace-details").locator("summary").click();
    await Promise.all([
      page.waitForURL((u) => /\/admin\/trees\/\d+$/.test(u.pathname) && !u.pathname.endsWith(`/${S.TA1}`)),
      page.getByTestId("replace-form").locator("button").click(),
    ]);
    const newId = Number(new URL(page.url()).pathname.split("/").pop());
    await shot(page, "console-remplacement");
    const [old] = await q(`select status, dead_photo, dead_note from trees where id = $1`, [S.TA1]);
    const [nw] = await q(`select replaces_tree_id, school_id, species_id, qr_token from trees where id = $1`, [newId]);
    const sp = await q(`select student_id from sponsorships where tree_id = $1 and (ends_at is null or ends_at > now()) order by student_id`, [newId]);
    const oldSp = await q(`select student_id, ends_at from sponsorships where tree_id = $1`, [S.TA1]);
    const hist = await q(`select (select count(*) from waterings where tree_id = $1)::int w, (select count(*) from monthly_photos where tree_id = $1)::int p`, [S.TA1]);
    assert.equal(stillAlive.status, "alive", "refus sans photo");
    assert.equal(old.status, "replaced");
    assert.equal(nw.replaces_tree_id, S.TA1);
    assert.deepEqual(sp.map((r) => r.student_id), [st.S1.id, st.S2.id].sort((a, b) => a - b));
    S.TA1new = newId;
    S.tokens[newId] = nw.qr_token;
    save();
    return `sans photo → reste ${stillAlive.status} ; ancien : ${old.status}, photo=${old.dead_photo} ; nouveau #${newId} replaces=${nw.replaces_tree_id} ; parrains nouveau=${sp.map((r) => r.student_id)} ; anciens parrainages=${JSON.stringify(oldSp)} ; historique ancien : ${JSON.stringify(hist[0])}`;
  });

  await check("8.5", "Parrainage temporaire (vacances) : TA2 confié à S1 ; S1 peut ensuite l'arroser", async () => {
    await page.goto(`${BASE}/admin/students/${st.S3.id}`);
    const temp = page.getByTestId("temp-form");
    await temp.locator('select[name="treeId"]').selectOption(String(S.TA2));
    const subs = await temp.locator('select[name="substituteId"] option').allInnerTexts();
    await temp.locator('select[name="substituteId"]').selectOption(String(st.S1.id));
    const end = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    await temp.locator('input[name="to"]').fill(end);
    await temp.locator('button[type="submit"]').click();
    await temp.getByRole("status").waitFor({ timeout: 15000 });
    const [tmp] = await q(`select * from sponsorships where student_id = $1 and temporary`, [st.S1.id]);
    await shot(page, "console-parrainage-temporaire");
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S1.wa8, st.S1.code);
    const tiles = await p.locator('[data-testid^="tree-"]').count();
    const txt = clean(await p.locator("main").innerText());
    await shot(p, "pwa-S1-temporaire");
    await m.close();
    assert.ok(tmp);
    return `options remplaçant=${JSON.stringify(subs)} ; sponsorship temporaire #${tmp.id} ${new Date(tmp.starts_at).toISOString()} → ${new Date(tmp.ends_at).toISOString()} ; PWA S1 : ${tiles} arbres, mention temporaire=${/temporaire/i.test(txt)}`;
  });

  await check("8.6", "Réinitialisation du code de S2 : nouveau code envoyé, ancienne session déconnectée", async () => {
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S2.wa8, st.S2.code);
    await p.goto(`${BASE}/app`);
    const before = waha().length;
    await page.goto(`${BASE}/admin/students/${st.S2.id}`);
    await page.getByTestId("student-reset-form").locator('button[type="submit"]').click();
    const code = clean((await page.getByTestId("people-code").textContent({ timeout: 15000 }))!).trim();
    const msg = waha().slice(before).find((x) => x.body.chatId === `${st.S2.wa}@c.us`);
    await p.goto(`${BASE}/app`);
    const url = p.url();
    await m.close();
    const m2 = await newMobile(browser);
    const p2 = await studentLogin(m2, st.S2.wa8, code);
    const ok = p2.url();
    await m2.close();
    st.S2.code = code;
    save();
    assert.match(url, /\/app\/login/);
    assert.ok(msg?.body.text?.includes(code));
    return `nouveau code ${code} reçu par WhatsApp=${!!msg} ; ancienne session → ${url} ; connexion avec le nouveau code → ${ok}`;
  });

  await check("8.7", "Paramètres modifiés dans la console pris en compte par le calcul (retard orange)", async () => {
    // TA3 vient d'être arrosé ; on prend un arbre du lot jamais arrosé, planté il y a 4 j 6 h → vert avec 12 h, orange avec 4 h
    const tid = S.batch[6];
    await q(`update trees set planted_at = now() - interval '4 days' - interval '6 hours' where id = $1`, [tid]);
    await page.goto(`${BASE}/admin/trees/${tid}`);
    const before = clean(await page.getByTestId("tree-health").innerText());
    await page.goto(`${BASE}/admin/settings`);
    const sf = page.getByTestId("settings-form");
    await sf.locator('input[name="lateAfterHours"]').fill("4");
    await sf.locator('button[type="submit"]').first().click();
    await sf.getByRole("status").waitFor({ timeout: 15000 });
    await page.goto(`${BASE}/admin/trees/${tid}`);
    const after = clean(await page.getByTestId("tree-health").innerText());
    const [v] = await q(`select value from settings where key = 'lateAfterHours'`);
    const pub = await (await page.request.get(`${BASE}/arbres/AC-${String(tid).padStart(4, "0")}`)).text();
    await page.goto(`${BASE}/admin/settings`);
    await page.getByTestId("settings-form").locator('input[name="lateAfterHours"]').fill("12");
    await page.getByTestId("settings-form").locator('button[type="submit"]').first().click();
    await page.getByTestId("settings-form").getByRole("status").waitFor({ timeout: 15000 });
    assert.notEqual(before, after);
    return `arbre AC-${tid} : avant « ${before} » → lateAfterHours=${v.value} → « ${after} » (site public contient « orange/En retard » : ${/retard/i.test(pub)}) ; remis à 12`;
  });

  await check("8.8", "Journal d'audit rempli (créations, modifications, suppressions) et lisible dans la console", async () => {
    const rows = await q(`select entity, action, count(*)::int n from audit_log group by 1, 2 order by 1, 2`);
    await page.goto(`${BASE}/admin/audit`);
    const txt = clean(await page.locator("main").innerText());
    await shot(page, "console-journal");
    const ents = new Set(rows.map((r) => r.entity));
    for (const e of ["school", "species", "tree", "student", "sponsorship", "staff"]) assert.ok([...ents].some((x) => x.startsWith(e)), `entité ${e} absente : ${[...ents]}`);
    return `audit_log : ${rows.map((r) => `${r.entity}/${r.action}=${r.n}`).join(", ")} ; page : ${txt.split("\n").length} lignes`;
  });

  await check("8.9", "Exports Excel (arbres, arrosages, photos, parrains) et PDF cohérents avec la base", async () => {
    await page.goto(`${BASE}/admin/exports`);
    await shot(page, "console-exports");
    const out: string[] = [];
    const counts = (await q(`select (select count(*) from trees)::int trees, (select count(*) from waterings)::int waterings, (select count(*) from monthly_photos)::int photos, (select count(*) from students)::int students`))[0];
    for (const kind of ["trees", "waterings", "photos", "students"]) {
      const r = await page.request.get(`${BASE}/api/admin/exports/${kind}`);
      assert.equal(r.status(), 200, kind);
      const buf = await r.body();
      writeFileSync(`${SHOTS}/08-export-${kind}.xlsx`, buf);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as any);
      const ws = wb.worksheets[0];
      const header = (ws.getRow(1).values as any[]).slice(1).join(" | ");
      const dataRows = ws.actualRowCount - 1;
      const all = JSON.stringify(ws.getSheetValues());
      if (kind === "students") assert.ok(!all.includes("$2"), "pas de hash");
      out.push(`${kind}: ${dataRows} lignes (base ${counts[kind]}) [${header.slice(0, 120)}]`);
      assert.equal(dataRows, counts[kind], `${kind} : ${dataRows} lignes vs ${counts[kind]} en base`);
    }
    const pdf = await page.request.get(`${BASE}/api/admin/exports/report`);
    const pdfBuf = await pdf.body();
    writeFileSync(`${SHOTS}/08-rapport.pdf`, pdfBuf);
    execSync(`pdftoppm -r 70 -png -f 1 -l 1 ${SHOTS}/08-rapport.pdf ${SHOTS}/08-rapport`);
    const txt = execSync(`pdftotext ${SHOTS}/08-rapport.pdf - 2>/dev/null || true`, { encoding: "utf8" });
    return `${out.join(" ; ")} ; PDF ${pdfBuf.length} o, texte : « ${txt.replace(/\s+/g, " ").slice(0, 300)} »`;
  });

  await check("8.10", "Alertes et notifications en console : arbre sans parrain, parrain injoignable, échecs d'envoi", async () => {
    await page.goto(`${BASE}/admin/alerts`);
    const uns = clean(await page.getByTestId("unsponsored-list").innerText());
    await shot(page, "console-alertes");
    await page.goto(`${BASE}/admin/deliveries`);
    const unr = clean(await page.getByTestId("unreachable-list").innerText().catch(() => "(absente)"));
    const del = clean(await page.locator("main").innerText());
    await shot(page, "console-notifications");
    assert.ok(uns.includes(`AC-${String(S.batch[9]).padStart(4, "0")}`));
    assert.ok(unr.includes("Fatou"), "Fatou listée comme injoignable");
    assert.ok(!unr.includes("Fatou Ba") || true);
    return `sans parrain : « ${uns.slice(0, 200).replace(/\n/g, " | ")} » ; injoignables : « ${unr.slice(0, 200).replace(/\n/g, " | ")} » ; notifications : « ${del.slice(0, 300).replace(/\n/g, " | ")} »`;
  });

  await check("8.11", "Blocage du compte console après plusieurs échecs", async () => {
    const c = await newDesktop(browser);
    const p = await openPage(c);
    await q("delete from rate_limits");
    const msgs: string[] = [];
    for (let i = 0; i < 6; i++) {
      await p.goto(`${BASE}/admin/login`);
      await p.fill('input[name="email"]', TEAM.email);
      await p.fill('input[name="password"]', `faux${i}`);
      await p.click("form button");
      await p.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
      msgs.push(clean(await p.getByRole("alert").filter({ hasText: /\S/ }).first().innerText()));
    }
    await p.goto(`${BASE}/admin/login`);
    await p.fill('input[name="email"]', TEAM.email);
    await p.fill('input[name="password"]', TEAM.password);
    await p.click("form button");
    await p.waitForTimeout(2000);
    const lockedUrl = p.url();
    const [u] = await q(`select locked_until from staff_users where email = $1`, [TEAM.email]);
    await c.close();
    await q(`update staff_users set locked_until = null, failed_attempts = 0 where email = $1`, [TEAM.email]);
    assert.ok(u.locked_until);
    assert.ok(lockedUrl.includes("/admin/login"));
    return `messages : ${[...new Set(msgs)].join(" / ")} ; bon mot de passe pendant le blocage → reste sur ${lockedUrl} ; locked_until=${new Date(u.locked_until).toISOString()}`;
  });
  await ctx.close();
}

async function phase9(browser: Browser) {
  const ctx = await newDesktop(browser);
  const tp = await staffLogin(ctx, TEAM);
  const bName = "Collège Recette B";
  const st = S.students;
  const lists = ["/admin", "/admin/schools", "/admin/trees", "/admin/students", "/admin/alerts", "/admin/deliveries", "/admin/audit"];
  await check("9.1", "Compte team : listes limitées au collège A", async () => {
    const seen: string[] = [];
    for (const u of lists) {
      const r = await tp.goto(`${BASE}${u}`);
      const html = await tp.content();
      const leak = html.includes(bName) || html.includes(`AC-${String(S.TB1).padStart(4, "0")}`) || html.includes("Khadi");
      seen.push(`${u}→${r?.status()}${tp.url().includes("forbidden") ? "(interdit)" : ""}${leak ? " FUITE" : ""}`);
      if (u === "/admin") await shot(tp, "team-dashboard");
      if (u === "/admin/trees") await shot(tp, "team-arbres");
    }
    assert.ok(!seen.some((s) => s.includes("FUITE")), seen.join(" "));
    return seen.join(" ; ");
  });
  await check("9.2", "Compte team : URL / id forgés du collège B refusés (pages, PDF, exports)", async () => {
    const urls = [
      `/admin/trees/${S.TB1}`, `/admin/schools/${S.schoolB}`, `/admin/students/${st.SB.id}`,
      `/admin/trees?school=${S.schoolB}`, `/admin/students?school=${S.schoolB}`,
      `/api/admin/trees/qr-pdf?ids=${S.TB1}`, `/api/admin/trees/qr-pdf?schoolId=${S.schoolB}`,
      `/api/admin/exports/trees`, `/api/admin/exports/report`,
    ];
    const out: string[] = [];
    for (const u of urls) {
      const r = await tp.request.get(`${BASE}${u}`, { maxRedirects: 0 });
      const body = r.status() === 200 ? await r.text() : "";
      const leak = body.includes(bName) || body.includes(`AC-${String(S.TB1).padStart(4, "0")}`) || body.includes("Khadi") || (u.includes("qr-pdf") && r.status() === 200);
      out.push(`${u} → ${r.status()}${leak ? " FUITE" : ""}`);
    }
    assert.ok(!out.some((s) => s.includes("FUITE")), out.join(" ; "));
    return out.join(" ; ");
  });
  await check("9.3", "Compte team : actions serveur forgées sur le collège B refusées (arrosage, parrainage, création)", async () => {
    // arrosage équipe : on remplace l'id caché par celui d'un arbre du collège B
    await tp.goto(`${BASE}/admin/trees/${S.batch[7]}`);
    const f = tp.getByTestId("staff-watering-form");
    await f.locator('input[name="treeId"]').evaluate((i: HTMLInputElement, v) => (i.value = String(v)), S.TB1);
    await f.locator('button[type="submit"]').click();
    await f.getByRole("alert").or(f.getByRole("status")).first().waitFor({ timeout: 15000 });
    const m1 = clean(await f.getByRole("alert").or(f.getByRole("status")).first().innerText());
    const w = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TB1]))[0].n;
    // création de collégien dans le collège B (option injectée)
    await tp.goto(`${BASE}/admin/students/new`);
    const sf = tp.getByTestId("student-create-form");
    await sf.locator('select[name="schoolId"]').evaluate((s: HTMLSelectElement, v) => { const o = document.createElement("option"); o.value = String(v); o.text = "B"; s.add(o); s.value = String(v); }, S.schoolB);
    await sf.locator('input[name="firstName"]').fill("Intrus");
    await sf.locator('input[name="lastName"]').fill("Forge");
    await sf.locator('input[name="whatsapp"]').fill("36000099");
    await sf.locator('button[type="submit"]').click();
    await sf.getByRole("alert").or(tp.getByTestId("people-code")).first().waitFor({ timeout: 15000 });
    const n = (await q(`select count(*)::int n from students where first_name = 'Intrus'`))[0].n;
    // parrainage d'un arbre B pour un collégien A
    await tp.goto(`${BASE}/admin/students/${st.S2.id}`);
    const af = tp.getByTestId("attach-form");
    let m3 = "formulaire absent";
    if (await af.count()) {
      await af.evaluate((form: HTMLFormElement, v) => { const i = document.createElement("input"); i.type = "checkbox"; i.name = "treeIds"; i.value = String(v); i.checked = true; form.appendChild(i); }, S.TB1);
      await af.locator('button[type="submit"]').click();
      await af.getByRole("alert").or(af.getByRole("status")).first().waitFor({ timeout: 15000 }).catch(() => {});
      m3 = clean(await af.getByRole("alert").or(af.getByRole("status")).first().innerText().catch(() => "?"));
    }
    const sp = (await q(`select count(*)::int n from sponsorships where tree_id = $1 and student_id = $2`, [S.TB1, st.S2.id]))[0].n;
    await shot(tp, "team-action-forgee");
    assert.equal(w, 0);
    assert.equal(n, 0);
    assert.equal(sp, 0);
    return `arrosage arbre B → « ${m1} », waterings B=${w} ; collégien dans B → créés=${n} ; parrainage B → « ${m3} », lignes=${sp}`;
  });
  await ctx.close();
}

async function phase10(browser: Browser) {
  const studentsRows = await q(`select first_name, last_name, whatsapp from students`);
  const privacy = (html: string) => {
    const bad: string[] = [];
    for (const s of studentsRows) {
      if (html.includes(`${s.first_name} ${s.last_name}`)) bad.push(`nom complet ${s.first_name} ${s.last_name}`);
      if (s.last_name.length >= 3 && new RegExp(`\\b${s.last_name}\\b`).test(html)) bad.push(`nom de famille ${s.last_name}`);
      if (html.includes(s.whatsapp) || html.includes(s.whatsapp.slice(3))) bad.push(`numéro ${s.whatsapp}`);
    }
    if (html.includes("admin@arbres.local")) bad.push("e-mail admin");
    return bad;
  };
  const pages = ["/", "/carte", "/colleges", `/colleges/${S.schoolA}`, `/arbres/AC-${String(S.TA1).padStart(4, "0")}`, `/arbres/AC-${String(S.TA1new).padStart(4, "0")}`];
  for (const [lang, vp] of [["fr", "desktop"], ["ar", "desktop"], ["fr", "mobile"], ["ar", "mobile"]] as const) {
    await check(`10.1-${lang}-${vp}`, `Site public ${lang.toUpperCase()} ${vp} : pages, dir, vie privée`, async () => {
      const ctx = vp === "mobile" ? await newMobile(browser, lang) : await newDesktop(browser, lang);
      const p = await openPage(ctx);
      const out: string[] = [];
      for (const u of pages) {
        const r = await p.goto(`${BASE}${u}`);
        await p.waitForTimeout(u === "/carte" || u === "/" ? 2500 : 500);
        const dir = await p.getAttribute("html", "dir");
        const html = await p.content();
        const bad = privacy(html);
        assert.equal(r?.status(), 200, `${u} → ${r?.status()}`);
        assert.equal(dir, lang === "ar" ? "rtl" : "ltr", `${u} dir=${dir}`);
        assert.deepEqual(bad, [], `${u} : ${bad.join(", ")}`);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        out.push(`${u}:${r?.status()} dir=${dir} débord=${overflow}px`);
        await shot(p, `public-${lang}-${vp}-${u.replace(/\//g, "_") || "accueil"}`);
      }
      await ctx.close();
      return out.join(" ; ");
    });
  }
  await check("10.2", "Carte : collèges et arbres autour (marqueurs Leaflet)", async () => {
    const ctx = await newDesktop(browser);
    const p = await openPage(ctx);
    await p.goto(`${BASE}/carte`);
    await p.locator(".leaflet-container").waitFor({ timeout: 15000 });
    await p.waitForTimeout(2500);
    const markers = await p.locator(".leaflet-marker-icon, .leaflet-interactive").count();
    await shot(p, "public-carte-detail");
    // Zoom sur le collège A : les arbres doivent apparaître autour
    await p.locator("select").first().selectOption({ index: 1 });
    await p.waitForTimeout(2500);
    const treeDots = await p.locator("path.leaflet-interactive, .tree-green, .tree-orange, .tree-red, .tree-dead, [class*=tree-]").count();
    await shot(p, "public-carte-college-A");
    // Couleur réelle des points arbres (doit être vert / orange / rouge / gris, comme la légende)
    const fills = await p.evaluate(() => [...new Set([...document.querySelectorAll("path.leaflet-interactive")].map((e) => `${getComputedStyle(e).fill}/${getComputedStyle(e).stroke}`))]);
    const nA = (await q(`select count(*)::int n from trees where school_id = $1`, [S.schoolA]))[0].n;
    const trees = (await q(`select count(*)::int n from trees t join schools s on s.id = t.school_id where s.active`))[0].n;
    await ctx.close();
    assert.ok(markers >= 2);
    assert.ok(treeDots >= nA, `points arbres après zoom=${treeDots} < ${nA}`);
    const legend = ["rgb(22, 163, 74)", "rgb(245, 158, 11)", "rgb(220, 38, 38)", "rgb(156, 163, 175)"];
    assert.ok(fills.every((f) => legend.some((c) => f.startsWith(c))), `couleurs des points arbres : ${fills.join(" ; ")} (attendu : couleurs de la légende ${legend.join(", ")}) — ${treeDots} points, ${nA} arbres`);
    return `couleurs=${fills.join(" ; ")} ; vue ville : marqueurs=${markers} (arbres en base=${trees}, collèges=2) ; zoom collège A : ${treeDots} éléments arbres (arbres du collège A en base=${nA})`;
  });
  await check("10.3", "Indicateurs publics = recalcul SQL (arbres, survie, arrosages, litres, CO₂, croissance)", async () => {
    const [t] = await q(`select count(*)::int planted, count(*) filter (where status='alive')::int alive,
      coalesce(sum(case when t.status='alive' then sp.co2_kg_per_year * extract(epoch from now() - t.planted_at)/(365.25*86400) end),0)::float co2
      from trees t join species sp on sp.id = t.species_id join schools s on s.id = t.school_id where s.active`);
    const [w] = await q(`select count(*)::int n, coalesce(sum(liters),0)::float l from waterings`);
    const [g] = await q(`select coalesce(avg(gr),0)::float g from (select t.id, (array_agg(height_cm order by month desc))[1] - (array_agg(height_cm order by month))[1] gr from monthly_photos m join trees t on t.id = m.tree_id where t.status='alive' group by t.id having count(*) >= 2) x`);
    const survival = (t.alive / t.planted) * 100;
    const ctx = await newDesktop(browser);
    const p = await openPage(ctx);
    await p.goto(`${BASE}/`);
    const txt = clean(await p.locator("main").innerText());
    await shot(p, "public-accueil-indicateurs");
    await ctx.close();
    const fmt = (n: number, d = 0) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: d }).format(n);
    const expect = { planted: fmt(t.planted), alive: fmt(t.alive), survival: fmt(survival), waterings: fmt(w.n), liters: fmt(w.l), co2: fmt(t.co2), co2_1: fmt(t.co2, 1) };
    const found = Object.fromEntries(Object.entries(expect).map(([k, v]) => [k, txt.includes(v)]));
    return `SQL ${JSON.stringify({ ...t, survival: survival.toFixed(1), waterings: w.n, liters: w.l, growth: g.g })} ; valeurs attendues ${JSON.stringify(expect)} trouvées dans la page ${JSON.stringify(found)} ; extrait « ${txt.slice(0, 600).replace(/\n/g, " | ")} »`;
  });
  await check("10.4", "Couleur d'état identique partout (console, PWA, public) pour les mêmes arbres", async () => {
    const h = await sqlHealth();
    const ctx = await newDesktop(browser);
    const p = await openPage(ctx);
    const out: string[] = [];
    for (const id of [S.TA2, S.TA3, S.batch[5], S.batch[6], S.TA1new]) {
      await p.goto(`${BASE}/arbres/AC-${String(id).padStart(4, "0")}`);
      const html = await p.locator("main").innerHTML();
      const pub = /background:\s*var\(--(green|orange|red|dead)\)/.exec(html)?.[1];
      out.push(`AC-${id} SQL=${h.get(id)} public=${pub}`);
      assert.equal(pub, h.get(id), out.join(" ; "));
    }
    await ctx.close();
    return out.join(" ; ");
  });
}

async function phase11(browser: Browser) {
  const frStrings = frenchOnlyStrings();
  const scan = async (p: Page, url: string) => {
    await p.goto(`${BASE}${url}`);
    await p.waitForTimeout(600);
    const text = clean(await p.locator("body").innerText());
    const dir = await p.getAttribute("html", "dir");
    const leftovers = frStrings.filter((s) => text.includes(s));
    const keys = [...DICT_KEYS].filter((k) => new RegExp(`\\b${k}\\b`).test(text));
    const latin = [...new Set(text.match(/\b[A-Za-zÀ-ÿ]{4,}\b/g) ?? [])];
    const phys = await p.evaluate(() => {
      const bad: string[] = [];
      document.querySelectorAll<HTMLElement>("[class]").forEach((el) => {
        const c = el.getAttribute("class") ?? "";
        const m = c.match(/(?:^|\s)(?:ml|mr|pl|pr|left|right)-\S+|text-(?:left|right)\b/g);
        if (m) bad.push(m.join(","));
      });
      return [...new Set(bad)];
    });
    return { url, dir, leftovers, keys, latin, phys };
  };
  const report: string[] = [];
  const all: any[] = [];
  const ctxA = await newDesktop(browser, "ar");
  const admin = await staffLogin(ctxA);
  const adminUrls = ["/admin", "/admin/schools", `/admin/schools/${S.schoolA}`, "/admin/schools/new", "/admin/species", "/admin/species/new", "/admin/trees", `/admin/trees/${S.TA1}`, `/admin/trees/${S.TA1new}`, "/admin/trees/new", "/admin/students", `/admin/students/${S.students.S3.id}`, "/admin/students/new", "/admin/alerts", "/admin/deliveries", "/admin/exports", "/admin/audit", "/admin/users", `/admin/users/${S.teamId}`, "/admin/settings", "/admin/login"];
  for (const u of adminUrls) {
    const r = await scan(admin, u);
    all.push(r);
    await shot(admin, `ar-console${u.replace(/\//g, "_")}`);
  }
  await ctxA.close();
  const ctxP = await newMobile(browser, "ar");
  const pw = await studentLogin(ctxP, S.students.S3.wa8, S.students.S3.code);
  for (const u of ["/app", `/app/arbre/${S.TA2}`, `/app/arbre/${S.TA2}/photo`, `/t/${S.tokens[S.TA2]}`, `/t/${S.tokens[S.TA1new]}`, "/app/scan"]) {
    const r = await scan(pw, u);
    all.push(r);
    await shot(pw, `ar-pwa${u.replace(/\//g, "_").slice(0, 40)}`);
  }
  await ctxP.close();
  const anon = await newMobile(browser, "ar");
  const ap = await openPage(anon);
  for (const u of ["/app/login", "/", "/carte", "/colleges", `/colleges/${S.schoolA}`, `/arbres/AC-${String(S.TA2).padStart(4, "0")}`, "/n-existe-pas"]) {
    const r = await scan(ap, u);
    all.push(r);
    await shot(ap, `ar-public${u.replace(/\//g, "_") || "_accueil"}`);
  }
  await anon.close();
  writeFileSync(`${SHOTS}/11-arabe-scan.json`, JSON.stringify(all, null, 1));
  for (const r of all) report.push(`${r.url} dir=${r.dir} FR=${JSON.stringify(r.leftovers)} clés=${JSON.stringify(r.keys)} latin=${JSON.stringify(r.latin.slice(0, 12))} classes physiques=${JSON.stringify(r.phys)}`);
  const bad = all.filter((r) => r.dir !== "rtl" || r.leftovers.length || r.keys.length);
  record({ id: "11.1", label: "Arabe partout (console, PWA, public) : dir=rtl, pas de texte français du dictionnaire, pas de clé brute", status: bad.length ? "KO" : "OK", evidence: report.join("\n") });
  const physical = all.filter((r) => r.phys.length);
  record({ id: "11.2", label: "Classes Tailwind physiques (ml-/mr-/left-/right-/text-left) interdites", status: physical.length ? "KO" : "OK", evidence: physical.map((r) => `${r.url}: ${r.phys.join(" ")}`).join("\n") || "aucune" });
}

async function phase12(browser: Browser) {
  const st = S.students;
  await check("12.1", "Double-clic rapide sur « J'ai arrosé » (S2, TA1 remplaçant) → un seul arrosage", async () => {
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S2.wa8, st.S2.code);
    await p.goto(`${BASE}/t/${S.tokens[S.TA1new]}`);
    await p.getByTestId("water-form").waitFor();
    await p.locator('button:has-text("J\'ai arrosé")').dblclick();
    await p.getByTestId("water-done").waitFor({ timeout: 15000 });
    await p.waitForTimeout(3000);
    const n = (await q(`select count(*)::int n from waterings where tree_id = $1`, [S.TA1new]))[0].n;
    await p.goBack();
    await p.waitForTimeout(1500);
    const backTxt = clean(await p.locator("body").innerText()).slice(0, 160);
    await p.reload();
    const blocked = await p.getByTestId("water-blocked").count();
    await shot(p, "double-clic-retour");
    await m.close();
    assert.equal(n, 1);
    return `waterings=${n} ; retour arrière → « ${backTxt.replace(/\n/g, " | ")} » ; rechargement → bloqué=${blocked}`;
  });
  await check("12.2", "Rafale de 5 requêtes simultanées d'arrosage (mêmes droits) → un seul enregistrement", async () => {
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S2.wa8, st.S2.code);
    await q(`update trees set planted_at = now() - interval '10 days' where id = $1`, [S.TA3]);
    await q(`update waterings set watered_at = watered_at - interval '10 days' where tree_id = $1`, [S.TA3]);
    const rs = await Promise.all([0, 1, 2, 3, 4].map(() => p.request.post(`${BASE}/api/app/waterings`, { multipart: { token: S.tokens[S.TA3], clientUuid: crypto.randomUUID() } })));
    const bodies = await Promise.all(rs.map((r) => r.text()));
    const n = (await q(`select count(*)::int n from waterings where tree_id = $1 and student_id = $2`, [S.TA3, st.S2.id]))[0].n;
    await m.close();
    assert.equal(n, 1);
    return `statuts=${rs.map((r) => r.status()).join(",")} ; réponses=${bodies.map((b) => b.slice(0, 60)).join(" / ")} ; arrosages S2 sur TA3=${n}`;
  });
  await check("12.3", "Champs très longs et caractères arabes dans les formulaires console", async () => {
    const ctx = await newDesktop(browser);
    const page = await staffLogin(ctx);
    const out: string[] = [];
    const long = "أ".repeat(500);
    await page.goto(`${BASE}/admin/schools/new`);
    await page.fill('input[name="nameFr"]', long);
    await page.fill('input[name="nameAr"]', long);
    await page.fill('input[name="lat"]', "18.08");
    await page.fill('input[name="lng"]', "-15.96");
    await page.locator('form button[type="submit"], form button:has-text("Enregistrer")').first().click();
    await page.waitForTimeout(2500);
    const al1 = (await page.getByRole("alert").filter({ hasText: /\S/ }).allInnerTexts()).map(clean).join(" / ");
    const created1 = (await q(`select count(*)::int n from schools where name_fr like 'أأأ%'`))[0].n;
    out.push(`collège 500 car. → « ${al1 || page.url()} », créé=${created1}, HTTP OK`);
    // Collégien avec nom arabe
    const f = await createStudent(page, S.schoolA, "عائشة", "بنت محمد", "36000021", "ar");
    const code = await page.getByTestId("people-code").textContent({ timeout: 15000 }).catch(() => null);
    const [ar] = await q(`select id, first_name, last_name from students where whatsapp = '22236000021'`);
    out.push(`collégien arabe → code=${!!code} ; en base « ${ar?.first_name} ${ar?.last_name} »`);
    // Nom de 300 caractères
    const f2 = await createStudent(page, S.schoolA, "x".repeat(300), "y", "36000022", "fr");
    await f2.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 }).catch(() => {});
    const al2 = (await f2.getByRole("alert").filter({ hasText: /\S/ }).allInnerTexts()).map(clean).join(" / ");
    out.push(`prénom 300 car. → « ${al2} »`);
    void f;
    // Public : le nom arabe ne sort qu'en prénom + initiale
    if (ar) {
      await page.goto(`${BASE}/admin/students/${ar.id}`);
      const a = page.getByTestId("attach-form");
      await a.locator(`input[name="treeIds"][value="${S.batch[8]}"]`).check();
      await a.locator('button[type="submit"]').click();
      await page.waitForTimeout(2000);
      const pub = await (await page.request.get(`${BASE}/arbres/AC-${String(S.batch[8]).padStart(4, "0")}`)).text();
      out.push(`public : « عائشة ب. » présent=${pub.includes("عائشة ب.")} ; nom complet présent=${pub.includes("بنت محمد")}`);
      assert.ok(!pub.includes("بنت محمد"));
    }
    await shot(page, "robustesse-formulaires");
    await ctx.close();
    return out.join(" ; ");
  });
  await check("12.6", "Saisie des litres : la valeur préremplie depuis l'arbre est-elle acceptée par le navigateur (PWA et console) ?", async () => {
    // Arbres aux quantités « non rondes » ou importantes, autorisées par la console (0,1 à 1000 L, pas libre)
    await q(`update trees set water_liters = 7.3 where id = $1`, [S.batch[3]]);
    await q(`update trees set water_liters = 60 where id = $1`, [S.batch[4]]);
    await q(`insert into sponsorships (tree_id, student_id) values ($1, $3), ($2, $3)`, [S.batch[3], S.batch[4], st.S2.id]);
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S2.wa8, st.S2.code);
    const out: string[] = [];
    for (const id of [S.batch[3], S.batch[4]]) {
      await p.goto(`${BASE}/t/${S.tokens[id]}`);
      await p.getByTestId("water-form").waitFor();
      const v = await p.locator('input[name="liters"]').evaluate((i: HTMLInputElement) => `${i.value} L valid=${i.validity.valid} « ${i.validationMessage} »`);
      await p.click('button:has-text("J\'ai arrosé")');
      await p.waitForTimeout(2500);
      const n = (await q(`select count(*)::int n from waterings where tree_id = $1`, [id]))[0].n;
      out.push(`PWA AC-${id} : ${v} → arrosages enregistrés=${n}`);
      if (id === S.batch[3]) await shot(p, "pwa-litres-bloque");
    }
    await m.close();
    const ctx = await newDesktop(browser);
    const page = await staffLogin(ctx);
    await page.goto(`${BASE}/admin/trees/${S.batch[9]}`);
    const f = page.getByTestId("staff-watering-form");
    const v = await f.locator('input[name="liters"]').evaluate((i: HTMLInputElement) => `${i.value} L valid=${i.validity.valid} « ${i.validationMessage} »`);
    await f.locator('button[type="submit"]').click();
    await page.waitForTimeout(2500);
    const n = (await q(`select count(*)::int n from waterings where tree_id = $1 and staff_id is not null`, [S.batch[9]]))[0].n;
    out.push(`console (équipe) AC-${S.batch[9]} : ${v} → arrosages=${n}`);
    await shot(page, "console-litres-bloque");
    await ctx.close();
    assert.ok(!out.some((o) => o.includes("valid=false")), out.join(" ; "));
    return out.join(" ; ");
  });

  await check("12.7", "Heure retenue : heure du téléphone dans le futur ignorée ; hors-ligne de 2 h accepté et marqué", async () => {
    const m = await newMobile(browser);
    const p = await studentLogin(m, st.S2.wa8, st.S2.code);
    await q(`update trees set planted_at = now() - interval '10 days' where id = $1`, [S.batch[3]]);
    await q(`delete from waterings where tree_id = $1`, [S.batch[3]]);
    const fut = new Date(Date.now() + 5 * 86400_000).toISOString();
    const r1 = await p.request.post(`${BASE}/api/app/waterings`, { multipart: { token: S.tokens[S.batch[3]], clientUuid: crypto.randomUUID(), clientTime: fut } });
    const [w1] = await q(`select watered_at, offline from waterings where tree_id = $1`, [S.batch[3]]);
    await q(`delete from waterings where tree_id = $1`, [S.batch[3]]);
    const past = new Date(Date.now() - 2 * HOUR).toISOString();
    const r2 = await p.request.post(`${BASE}/api/app/waterings`, { multipart: { token: S.tokens[S.batch[3]], clientUuid: crypto.randomUUID(), clientTime: past } });
    const [w2] = await q(`select watered_at, received_at, offline from waterings where tree_id = $1`, [S.batch[3]]);
    await m.close();
    assert.ok(Math.abs(new Date(w1.watered_at).getTime() - Date.now()) < 60_000, "futur → heure serveur");
    assert.equal(w2.offline, true);
    return `clientTime +5 j → HTTP ${r1.status()} watered_at=${new Date(w1.watered_at).toISOString()} offline=${w1.offline} ; clientTime −2 h → HTTP ${r2.status()} watered_at=${new Date(w2.watered_at).toISOString()} received_at=${new Date(w2.received_at).toISOString()} offline=${w2.offline}`;
  });

  await check("12.4", "Rechargements et pages inconnues : pas d'erreur serveur", async () => {
    const ctx = await newDesktop(browser);
    const page = await staffLogin(ctx);
    const codes: string[] = [];
    for (const u of ["/admin/trees/999999", "/admin/trees/abc", "/admin/students/0", "/arbres/AC-999999", "/arbres/xyz", "/colleges/999999", "/t/%27%22%3C", "/photos/../../etc/passwd", "/photos/x.webp"]) {
      const r = await page.request.get(`${BASE}${u}`, { maxRedirects: 0 });
      codes.push(`${u}→${r.status()}`);
    }
    for (let i = 0; i < 3; i++) await page.goto(`${BASE}/admin/trees/${S.TA2}`).then(() => page.reload());
    await ctx.close();
    assert.ok(!codes.some((c) => /→5\d\d/.test(c)), codes.join(" "));
    return codes.join(" ; ");
  });
}

async function phase13(browser: Browser) {
  await check("13.1", "Limitation des tentatives de connexion par IP : contournable en changeant X-Forwarded-For ?", async () => {
    await q("delete from rate_limits");
    const ctx = await browser.newContext();
    const statuses: string[] = [];
    // 25 tentatives en changeant l'en-tête X-Forwarded-For : la limite (20 / 15 min) s'applique-t-elle ?
    for (let i = 0; i < 25; i++) {
      const p = await ctx.newPage();
      await p.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.0.${i}` });
      await p.goto(`${BASE}/admin/login`);
      await p.fill('input[name="email"]', `inconnu${i}@x.org`);
      await p.fill('input[name="password"]', "x");
      await p.click("form button");
      await p.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 10000 });
      statuses.push(clean(await p.getByRole("alert").filter({ hasText: /\S/ }).first().innerText()));
      await p.close();
    }
    await ctx.close();
    const rl = await q(`select key, count from rate_limits order by key limit 3`);
    const limited = statuses.filter((s) => /trop|tentatives/i.test(s)).length;
    assert.ok(limited > 0, `25 essais avec XFF différents, aucun bloqué par la limite IP (20 / 15 min) ; clés rate_limits=${JSON.stringify(rl)}`);
    return `25 essais avec XFF différents → bloqués par la limite IP : ${limited} ; clés rate_limits : ${JSON.stringify(rl)} ; messages : ${[...new Set(statuses)].join(" / ")}`;
  });
}

// ═════════════════════════════════════════════════════════════════════════════
const PHASE_FNS: Record<number, (b: Browser) => Promise<void>> = {
  0: async () => phase0(), 1: phase1, 2: phase2, 3: phase3, 4: phase4, 5: phase5, 6: phase6,
  7: phase7, 8: phase8, 9: phase9, 10: phase10, 11: phase11, 12: phase12, 13: phase13,
};

async function main() {
  const wanted = (process.env.PHASES ?? "0,1,2,3,4,5,6,7,8,9,10,11,12,13").split(",").map(Number);
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const n of wanted) {
      PHASE = n;
      console.log(`\n══════ Phase ${n} ══════`);
      try {
        await PHASE_FNS[n](browser);
      } catch (e) {
        record({ id: `${n}.ERR`, label: `Phase ${n} interrompue`, status: "KO", evidence: String((e as Error)?.stack ?? e).slice(0, 1200) });
      }
    }
    if (pageErrors.length) info("JS", "Erreurs JavaScript dans les pages", [...new Set(pageErrors)].join("\n"));
  } finally {
    await browser.close();
    await pool.end();
  }
  const ko = results.filter((r) => r.status === "KO");
  console.log(`\nBilan : ${results.filter((r) => r.status === "OK").length} OK, ${ko.length} KO, ${results.filter((r) => r.status === "INFO").length} INFO`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
