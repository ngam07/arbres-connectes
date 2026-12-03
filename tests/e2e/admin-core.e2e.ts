/**
 * Test de bout en bout de la console « cœur » (issues #2 et #3) dans un vrai navigateur.
 *   npx tsx tests/e2e/admin-core.e2e.ts
 * Variables : BASE_URL (défaut http://localhost:3101), DATABASE_URL, CHROME (défaut /usr/bin/google-chrome),
 *             ADMIN_EMAIL / ADMIN_PASSWORD, SHOTS (dossier des captures, défaut /tmp/shots-admin1).
 * Le serveur (next dev ou next start) doit tourner sur une base de TEST : le script y insère des données.
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
import sharp from "sharp";
import { Pool } from "pg";
import bcrypt from "bcryptjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3101";
const SHOTS = process.env.SHOTS ?? "/tmp/shots-admin1";
const EMAIL = process.env.ADMIN_EMAIL ?? process.env.SEED_ADMIN_EMAIL ?? "admin@arbres.local";
const PASSWORD = process.env.ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "Admin12345!";
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "./storage/uploads");
const RUN = Date.now().toString(36);

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

function step(msg: string) {
  console.log(`▶ ${msg}`);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** Image de test (JPEG) pour les champs photo. */
async function testImage(): Promise<string> {
  const file = path.join(SHOTS, "photo-test.jpg");
  const img = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 120, g: 90, b: 60 } } }).jpeg().toBuffer();
  await writeFile(file, img);
  return file;
}

async function treeIdFromUrl(page: Page): Promise<number> {
  const m = /\/admin\/trees\/(\d+)$/.exec(new URL(page.url()).pathname);
  assert.ok(m, `URL de fiche arbre attendue, reçu ${page.url()}`);
  return Number(m[1]);
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const photo = await testImage();
  const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome" });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  try {
    step("Connexion");
    await context.addCookies([{ name: "lang", value: "fr", url: BASE }]);
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[name="email"]', EMAIL);
    await page.fill('input[name="password"]', PASSWORD);
    await Promise.all([page.waitForURL(`${BASE}/admin`), page.click('button:has-text("Se connecter")')]);
    await page.getByRole("heading", { name: "Tableau de bord" }).waitFor();

    // ── Collège ────────────────────────────────────────────────────────────
    step("Création d'un collège (refus d'une position incohérente, puis clic sur la carte)");
    const schoolFr = `Collège E2E ${RUN}`;
    await page.goto(`${BASE}/admin/schools/new`);
    await page.fill('input[name="nameFr"]', schoolFr);
    await page.fill('input[name="nameAr"]', "إعدادية الاختبار");
    // Coordonnées impossibles → refus (la distance à la ville n'est plus contrôlée)
    await page.fill('input[name="lat"]', "95");
    await page.fill('input[name="lng"]', "-15.95");
    await page.click('button:has-text("Enregistrer")');
    await page.getByRole("alert").first().waitFor();
    // On vide la saisie (la carte revient au centre de la ville), puis clic → coordonnées remplies
    await page.fill('input[name="lat"]', "");
    await page.fill('input[name="lng"]', "");
    await page.locator('input[name="nameFr"]').click();
    const map = page.locator(".leaflet-container");
    await map.waitFor();
    const box = (await map.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2 + 20, box.y + box.height / 2 + 10);
    const lat = Number(await page.inputValue('input[name="lat"]'));
    const lng = Number(await page.inputValue('input[name="lng"]'));
    assert.ok(Math.abs(lat - 18.07) < 0.3 && Math.abs(lng + 15.96) < 0.3, `clic carte → ${lat},${lng}`);
    await shot(page, "fr-02-school-form");
    await Promise.all([page.waitForURL(`${BASE}/admin/schools`), page.click('button:has-text("Enregistrer")')]);
    await page.getByText(schoolFr).waitFor();
    const { rows: [school] } = await pool.query("select id from schools where name_fr = $1", [schoolFr]);
    assert.ok(school, "collège en base");
    await shot(page, "fr-03-schools");

    // ── Espèce ─────────────────────────────────────────────────────────────
    step("Création d'une espèce");
    const speciesFr = `Baobab ${RUN}`;
    await page.goto(`${BASE}/admin/species/new`);
    await page.fill('input[name="nameFr"]', speciesFr);
    await page.fill('input[name="nameAr"]', "التبلدي");
    await page.fill('input[name="waterLiters"]', "12.5");
    await page.fill('input[name="intervalDaysHot"]', "2");
    await page.fill('input[name="intervalDaysCool"]', "5");
    await page.fill('input[name="co2KgPerYear"]', "25");
    await Promise.all([page.waitForURL(`${BASE}/admin/species`), page.click('button:has-text("Enregistrer")')]);
    await page.getByText(speciesFr).waitFor();
    const { rows: [species] } = await pool.query("select id from species where name_fr = $1", [speciesFr]);
    await shot(page, "fr-04-species");

    // ── Arbre unitaire ─────────────────────────────────────────────────────
    step("Création d'un arbre unitaire (valeurs préremplies depuis l'espèce)");
    await page.goto(`${BASE}/admin/trees/new`);
    const unit = page.getByTestId("unit-form");
    await unit.locator('select[name="schoolId"]').selectOption(String(school.id));
    await unit.locator('select[name="speciesId"]').selectOption(String(species.id));
    assert.equal(await unit.locator('input[name="waterLiters"]').inputValue(), "12.5");
    assert.equal(await unit.locator('input[name="intervalDaysCool"]').inputValue(), "5");
    await unit.locator('input[name="waterLiters"]').fill("15");
    await shot(page, "fr-05-trees-new");
    await Promise.all([page.waitForURL(/\/admin\/trees\/\d+$/), unit.locator("button").click()]);
    const unitId = await treeIdFromUrl(page);
    const { rows: [unitRow] } = await pool.query("select water_liters, qr_token from trees where id = $1", [unitId]);
    assert.equal(unitRow.water_liters, 15);
    assert.ok(unitRow.qr_token.length >= 30, "jeton QR secret");

    // ── Lot de 5 ───────────────────────────────────────────────────────────
    step("Création d'un lot de 5 arbres");
    await page.goto(`${BASE}/admin/trees/new`);
    const batch = page.getByTestId("batch-form");
    await batch.locator('select[name="schoolId"]').selectOption(String(school.id));
    await batch.locator('select[name="speciesId"]').selectOption(String(species.id));
    await batch.locator('input[name="quantity"]').fill("5");
    await Promise.all([page.waitForURL(/batch=/), batch.locator("button").click()]);
    await page.getByTestId("batch-done").waitFor();
    const batchIds = new URL(page.url()).searchParams.get("batch")!.split(",").map(Number);
    assert.equal(batchIds.length, 5);
    await shot(page, "fr-06-batch-done");

    step("Téléchargement de la planche PDF");
    const href = await page.getByTestId("batch-print").getAttribute("href");
    const res = await page.request.get(`${BASE}${href}`);
    assert.equal(res.status(), 200);
    assert.equal(res.headers()["content-type"], "application/pdf");
    const pdf = await res.body();
    assert.ok(pdf.length > 2000 && pdf.subarray(0, 5).toString() === "%PDF-", "PDF non vide");
    await writeFile(path.join(SHOTS, "qr-batch.pdf"), pdf);
    // Sans session : refus (redirection vers la connexion)
    const anon = await (await browser.newContext()).request.get(`${BASE}${href}`, { maxRedirects: 0 });
    assert.ok(anon.status() >= 300 && anon.status() < 400, `accès anonyme refusé (${anon.status()})`);

    // Données de suivi pour la fiche : parrain, arrosages, photos mensuelles
    step("Préparation de données de suivi (parrain, arrosages, photos mensuelles)");
    const [deadId, replaceAliveId] = batchIds;
    const { rows: [student] } = await pool.query(
      `insert into students (school_id, first_name, last_name, class_name, whatsapp, code_hash)
       values ($1, 'Aminata', 'Diallo', '4e A', $2, 'x') returning id`,
      [school.id, `2229${String(Date.now()).slice(-7)}`],
    );
    await pool.query("insert into sponsorships (tree_id, student_id) values ($1, $2)", [deadId, student.id]);
    await pool.query(
      `insert into waterings (tree_id, student_id, liters, watered_at) values ($1, $2, 12.5, now() - interval '3 days')`,
      [deadId, student.id],
    );
    await mkdir(path.join(UPLOAD_DIR, "monthly"), { recursive: true });
    const heights = [["2026-09", 35], ["2026-10", 42], ["2026-11", 51], ["2026-12", 58]] as const;
    for (const [month, h] of heights) {
      const name = `monthly/e2e-${RUN}-${month}.webp`;
      await sharp({ create: { width: 200, height: 200, channels: 3, background: { r: 40, g: 140 + h, b: 70 } } }).webp().toFile(path.join(UPLOAD_DIR, name));
      await pool.query("insert into monthly_photos (tree_id, month, height_cm, photo) values ($1, $2, $3, $4)", [deadId, month, h, name]);
    }

    // ── Fiche + arbre mort ─────────────────────────────────────────────────
    step("Fiche arbre puis « Déclarer mort » (photo obligatoire)");
    await page.goto(`${BASE}/admin/trees/${deadId}`);
    await page.getByText("Aminata D.").first().waitFor();
    await page.locator("svg[role=img]").waitFor();
    await shot(page, "fr-07-tree-detail");
    await page.getByTestId("dead-details").locator("summary").click();
    const deadForm = page.getByTestId("dead-form");
    await deadForm.locator('input[name="photo"]').setInputFiles(photo);
    await deadForm.locator('textarea[name="note"]').fill("Desséché après la tempête de sable");
    await deadForm.locator("button").click();
    await page.getByTestId("tree-health").getByText("Mort").waitFor();
    const { rows: [deadRow] } = await pool.query("select status, dead_photo from trees where id = $1", [deadId]);
    assert.equal(deadRow.status, "dead");
    assert.ok(deadRow.dead_photo, "photo enregistrée");

    // ── Remplacement ───────────────────────────────────────────────────────
    step("Remplacement de l'arbre mort (parrains repris, historique conservé)");
    await page.getByTestId("replace-details").locator("summary").click();
    await Promise.all([
      page.waitForURL((u) => /\/admin\/trees\/\d+$/.test(u.pathname) && !u.pathname.endsWith(`/${deadId}`)),
      page.getByTestId("replace-form").locator("button").click(),
    ]);
    const newId = await treeIdFromUrl(page);
    await page.getByText("Aminata D.").first().waitFor();
    const { rows: [newRow] } = await pool.query("select replaces_tree_id, school_id, species_id from trees where id = $1", [newId]);
    assert.equal(newRow.replaces_tree_id, deadId);
    assert.equal(newRow.school_id, school.id);
    const { rows: [oldRow] } = await pool.query("select status from trees where id = $1", [deadId]);
    assert.equal(oldRow.status, "replaced");
    const { rows: [hist] } = await pool.query("select count(*)::int n from waterings where tree_id = $1", [deadId]);
    assert.equal(hist.n, 1, "historique conservé sur l'ancien arbre");
    await shot(page, "fr-08-tree-replacement");

    step("Remplacement d'un arbre vivant : photo exigée");
    await page.goto(`${BASE}/admin/trees/${replaceAliveId}`);
    await page.getByTestId("replace-details").locator("summary").click();
    await page.getByTestId("replace-form").locator('input[name="photo"]').setInputFiles(photo);
    await Promise.all([
      page.waitForURL((u) => /\/admin\/trees\/\d+$/.test(u.pathname) && !u.pathname.endsWith(`/${replaceAliveId}`)),
      page.getByTestId("replace-form").locator("button").click(),
    ]);

    step("Liste filtrée et tableau de bord");
    await page.goto(`${BASE}/admin/trees?school=${school.id}`);
    await page.getByTestId("print-selected").waitFor();
    await shot(page, "fr-09-trees-list");
    await page.goto(`${BASE}/admin`);
    await shot(page, "fr-01-dashboard");

    // ── Arabe ──────────────────────────────────────────────────────────────
    step("Bascule en arabe (dir=rtl)");
    await page.getByRole("button", { name: "العربية" }).first().click();
    await page.waitForFunction(() => document.documentElement.dir === "rtl");
    assert.equal(await page.getAttribute("html", "lang"), "ar");
    await page.getByRole("heading", { name: "لوحة القيادة" }).waitFor();
    await shot(page, "ar-01-dashboard");
    await page.goto(`${BASE}/admin/trees/${deadId}`);
    await page.getByText("استُبدلت بالشجرة").waitFor();
    await shot(page, "ar-02-tree-detail");
    await page.goto(`${BASE}/admin/trees?school=${school.id}`);
    await shot(page, "ar-03-trees-list");
    await page.goto(`${BASE}/admin/trees/new`);
    await shot(page, "ar-04-trees-new");
    await page.goto(`${BASE}/admin/schools/${school.id}`);
    await page.locator(".leaflet-container").waitFor();
    await shot(page, "ar-05-school-form");
    await page.goto(`${BASE}/admin/species`);
    await shot(page, "ar-06-species");

    // Retour au français
    await page.getByRole("button", { name: "Français" }).first().click();
    await page.waitForFunction(() => document.documentElement.dir === "ltr");

    step("Affichage mobile (390 px)");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/admin`);
    await shot(page, "fr-10-mobile-dashboard");
    await page.goto(`${BASE}/admin/trees/${newId}`);
    await shot(page, "fr-11-mobile-tree");
    await page.setViewportSize({ width: 1360, height: 900 });

    // ── Périmètre d'un membre « team » ──────────────────────────────────────
    step("Membre « team » : ne voit que ses collèges");
    const { rows: [other] } = await pool.query(
      "insert into schools (city_id, name_fr, name_ar, lat, lng) select id, $1, 'إعدادية أخرى', lat, lng from cities limit 1 returning id",
      [`Autre collège ${RUN}`],
    );
    const { rows: [otherTree] } = await pool.query(
      "insert into trees (school_id, species_id, qr_token, water_liters, interval_days_hot, interval_days_cool) values ($1, $2, $3, 10, 2, 4) returning id",
      [other.id, species.id, `e2e-${RUN}-other`],
    );
    const teamEmail = `team-${RUN}@arbres.local`;
    const { rows: [team] } = await pool.query(
      "insert into staff_users (name, email, password_hash, role) values ('Équipe E2E', $1, $2, 'team') returning id",
      [teamEmail, await bcrypt.hash("Team12345!", 10)],
    );
    await pool.query("insert into staff_schools (staff_id, school_id) values ($1, $2)", [team.id, school.id]);
    const teamCtx = await browser.newContext();
    await teamCtx.addCookies([{ name: "lang", value: "fr", url: BASE }]);
    const tp = await teamCtx.newPage();
    await tp.goto(`${BASE}/admin/login`);
    await tp.fill('input[name="email"]', teamEmail);
    await tp.fill('input[name="password"]', "Team12345!");
    await Promise.all([tp.waitForURL(`${BASE}/admin`), tp.click('button:has-text("Se connecter")')]);
    await tp.goto(`${BASE}/admin/trees`);
    assert.equal(await tp.getByText(`Autre collège ${RUN}`).count(), 0, "collège hors périmètre invisible");
    const forbidden = await tp.goto(`${BASE}/admin/trees/${otherTree.id}`);
    assert.equal(forbidden?.status(), 404, "fiche hors périmètre → 404");
    const pdfOther = await tp.request.get(`${BASE}/api/admin/trees/qr-pdf?ids=${otherTree.id}`);
    assert.equal(pdfOther.status(), 404, "QR hors périmètre refusé");
    await tp.goto(`${BASE}/admin/schools/new`);
    assert.ok(tp.url().includes("forbidden=1"), "création de collège réservée à admin+");
    await teamCtx.close();

    assert.deepEqual(errors, [], `erreurs JavaScript dans la page : ${errors.join(" | ")}`);
    console.log("✔ Tous les contrôles sont passés. Captures :", SHOTS);
  } catch (e) {
    await shot(page, "zz-failure").catch(() => {});
    throw e;
  } finally {
    await browser.close();
    await pool.end();
  }
}

main().catch((e) => {
  console.error("✘", e);
  process.exit(1);
});
