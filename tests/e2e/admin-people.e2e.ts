/**
 * Test navigateur de la console « parrains » (issues #4 et #5).
 *   npx tsx tests/e2e/admin-people.e2e.ts
 * Prérequis : serveur sur E2E_URL (défaut http://localhost:3102), base E2E_DATABASE_URL
 * (défaut : DATABASE_URL du .env), Chrome à /usr/bin/google-chrome.
 * Les données de test sont préfixées « E2E » et supprimées au début de chaque exécution.
 */
import "dotenv/config";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import { Pool } from "pg";
import { chromium, type Page } from "playwright-core";

const BASE = process.env.E2E_URL ?? "http://localhost:3102";
const SHOTS = "/tmp/shots-admin2";
const ADMIN = { email: process.env.SEED_ADMIN_EMAIL ?? "admin@arbres.local", password: process.env.SEED_ADMIN_PASSWORD ?? "Admin12345!" };
const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL });
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[];

mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const step = (s: string) => console.log(`• ${s}`);

async function cleanup() {
  const schools = `(select id from schools where name_fr like 'E2E%')`;
  const students = `(select id from students where school_id in ${schools})`;
  const trees = `(select id from trees where school_id in ${schools})`;
  await q(`delete from deliveries where student_id in ${students}`);
  await q(`delete from alerts where tree_id in ${trees} or student_id in ${students}`);
  await q(`delete from sessions where kind = 'student' and subject_id in ${students}`);
  await q(`delete from waterings where tree_id in ${trees}`);
  await q(`delete from monthly_photos where tree_id in ${trees}`);
  await q(`delete from sponsorships where tree_id in ${trees}`);
  await q(`delete from students where school_id in ${schools}`);
  await q(`delete from staff_schools where school_id in ${schools}`);
  await q(`delete from trees where school_id in ${schools}`);
  await q(`delete from schools where name_fr like 'E2E%'`);
  await q(`delete from sessions where kind = 'staff' and subject_id in (select id from staff_users where email like 'e2e-%')`);
  await q(`delete from staff_users where email like 'e2e-%'`);
  await q(`delete from settings where key = 'lateAfterHours'`);
}

async function setup() {
  const [city] = await q<{ id: number }>(`select id from cities order by id limit 1`);
  const [sp] = await q<{ id: number }>(`select id from species order by id limit 1`);
  const mk = async (fr: string, ar: string, lat: number) =>
    (await q<{ id: number }>(`insert into schools (city_id, name_fr, name_ar, lat, lng) values ($1,$2,$3,$4,-15.95) returning id`, [city.id, fr, ar, lat]))[0].id;
  const a = await mk("E2E Collège A", "إعدادية أ (اختبار)", 18.08);
  const b = await mk("E2E Collège B", "إعدادية ب (اختبار)", 18.09);
  const tree = async (school: number) =>
    (await q<{ id: number }>(
      `insert into trees (school_id, species_id, qr_token, water_liters, interval_days_hot, interval_days_cool) values ($1,$2,$3,10,2,4) returning id`,
      [school, sp.id, randomBytes(18).toString("base64url")],
    ))[0].id;
  const treesA = [await tree(a), await tree(a), await tree(a)];
  const treesB = [await tree(b), await tree(b)];
  const hash = await bcrypt.hash("000000", 4);
  const wa = () => `2224${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  const [sub] = await q<{ id: number }>(
    `insert into students (school_id, first_name, last_name, whatsapp, code_hash) values ($1,'Remplaçant','E2E',$2,$3) returning id`,
    [a, wa(), hash],
  );
  const [stB] = await q<{ id: number }>(
    `insert into students (school_id, first_name, last_name, whatsapp, code_hash) values ($1,'Élève','CollègeB',$2,$3) returning id`,
    [b, wa(), hash],
  );
  await q(`insert into alerts (type, tree_id, dedup_key, escalation) values ('watering_late', $1, $2, 1)`, [treesA[2], `tree:${treesA[2]}`]);
  await q(`insert into alerts (type, tree_id, dedup_key, escalation) values ('watering_critical', $1, $2, 2)`, [treesB[0], `tree:${treesB[0]}`]);
  return { a, b, treesA, treesB, subId: sub.id, studentB: stB.id };
}

async function login(page: Page, email: string, password: string) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await Promise.all([page.waitForURL((u) => u.pathname === "/admin"), page.click("form button")]);
}

async function main() {
  await cleanup();
  const data = await setup();
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    page.on("pageerror", (e) => console.error("  [erreur page]", e.message));

    step("connexion admin");
    await login(page, ADMIN.email, ADMIN.password);

    step("création d'un collégien : le code s'affiche une fois");
    const phone = `4${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    await page.goto(`${BASE}/admin/students/new`);
    const f = page.getByTestId("student-create-form");
    await f.locator('select[name="schoolId"]').selectOption(String(data.a));
    await f.locator('input[name="firstName"]').fill("Aminata");
    await f.locator('input[name="lastName"]').fill("Test");
    await f.locator('input[name="className"]').fill("4e B");
    await f.locator('input[name="whatsapp"]').fill(phone);
    await f.locator('select[name="lang"]').selectOption("ar");
    await f.locator('button[type="submit"]').click();
    const code1 = (await page.getByTestId("people-code").textContent({ timeout: 15000 }))!.trim();
    assert.match(code1, /^\d{6}$/);
    const waStatus = await page.getByTestId("people-wa-status").textContent();
    assert.ok(waStatus && waStatus.includes("not_implemented"), "le statut WhatsApp (échec) est indiqué");
    await shot(page, "01-student-created");
    const [stu] = await q<{ id: number; code_hash: string }>(`select id, code_hash from students where whatsapp = $1`, [`222${phone}`]);
    assert.ok(stu && (await bcrypt.compare(code1, stu.code_hash)), "hash du code en base");
    const [del] = await q<{ status: string }>(`select status from deliveries where student_id = $1`, [stu.id]);
    assert.equal(del?.status, "failed", "envoi journalisé");

    step("numéro déjà utilisé refusé");
    await f.locator('select[name="schoolId"]').selectOption(String(data.a));
    await f.locator('input[name="firstName"]').fill("Double");
    await f.locator('input[name="lastName"]').fill("Numéro");
    await f.locator('input[name="whatsapp"]').fill(`+222 ${phone}`);
    await f.locator('button[type="submit"]').click();
    await f.getByRole("alert").waitFor();

    step("fiche : rattachement à 2 arbres");
    await page.goto(`${BASE}/admin/students/${stu.id}`);
    const attach = page.getByTestId("attach-form");
    await attach.locator(`input[value="${data.treesA[0]}"]`).check();
    await attach.locator(`input[value="${data.treesA[1]}"]`).check();
    await attach.locator('button[type="submit"]').click();
    await page.getByTestId("sponsorship-list").locator("li").nth(1).waitFor({ timeout: 15000 });
    const sps = await q(`select * from sponsorships where student_id = $1`, [stu.id]);
    assert.equal(sps.length, 2);

    step("réinitialisation du code");
    await q(`update students set failed_attempts = 3, locked_until = now() + interval '1 hour' where id = $1`, [stu.id]);
    await q(`insert into sessions (token_hash, kind, subject_id, expires_at) values ($1, 'student', $2, now() + interval '1 day')`, [randomBytes(16).toString("hex"), stu.id]);
    await page.getByTestId("student-reset-form").locator('button[type="submit"]').click();
    const code2 = (await page.getByTestId("people-code").textContent({ timeout: 15000 }))!.trim();
    assert.match(code2, /^\d{6}$/);
    const [after] = await q<{ code_hash: string; failed_attempts: number; locked_until: Date | null }>(
      `select code_hash, failed_attempts, locked_until from students where id = $1`, [stu.id]);
    assert.ok(await bcrypt.compare(code2, after.code_hash), "nouveau code valide");
    assert.equal(after.failed_attempts, 0);
    assert.equal(after.locked_until, null);
    const sess = await q(`select 1 from sessions where kind = 'student' and subject_id = $1`, [stu.id]);
    assert.equal(sess.length, 0, "sessions révoquées");
    await shot(page, "02-code-reset");

    step("parrainage temporaire (vacances)");
    const temp = page.getByTestId("temp-form");
    await temp.locator('select[name="treeId"]').selectOption(String(data.treesA[0]));
    await temp.locator('select[name="substituteId"]').selectOption(String(data.subId));
    const end = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    await temp.locator('input[name="to"]').fill(end);
    await temp.locator('button[type="submit"]').click();
    await temp.getByRole("status").waitFor({ timeout: 15000 });
    const tmp = await q(`select * from sponsorships where student_id = $1 and temporary`, [data.subId]);
    assert.equal(tmp.length, 1);
    await shot(page, "03-student-page");

    step("audit : aucune trace du code");
    const logs = await q<{ data: unknown }>(`select data from audit_log where entity = 'student' and entity_id = $1`, [stu.id]);
    for (const l of logs) {
      const s = JSON.stringify(l.data ?? {});
      assert.ok(!s.includes(code1) && !s.includes(code2), "code absent du journal");
    }

    step("liste des parrains et alertes");
    await page.goto(`${BASE}/admin/students?school=${data.a}`);
    await shot(page, "04-students-list");
    await page.goto(`${BASE}/admin/alerts`);
    await page.getByTestId("unsponsored-list").waitFor();
    await shot(page, "05-alerts");
    await page.goto(`${BASE}/admin/deliveries`);
    await shot(page, "06-deliveries");
    await page.goto(`${BASE}/admin/audit`);
    await shot(page, "07-audit");

    step("création d'un utilisateur « équipe » limité au collège A");
    const teamEmail = `e2e-team-${Date.now()}@arbres.local`;
    const teamPw = "Equipe2026ok";
    await page.goto(`${BASE}/admin/users`);
    const uf = page.getByTestId("user-create-form");
    await uf.locator('input[name="name"]').fill("Équipe E2E");
    await uf.locator('input[name="email"]').fill(teamEmail);
    await uf.locator('input[name="password"]').fill(teamPw);
    await uf.locator('select[name="role"]').selectOption("team");
    await uf.locator(`input[name="schoolIds"][value="${data.a}"]`).check();
    await uf.locator('button[type="submit"]').click();
    await uf.getByRole("status").waitFor({ timeout: 15000 });
    await shot(page, "08-users");

    step("garde-fou : impossible de se désactiver soi-même");
    const [me] = await q<{ id: number }>(`select id from staff_users where lower(email) = lower($1)`, [ADMIN.email]);
    await page.goto(`${BASE}/admin/users/${me.id}`);
    const ef = page.getByTestId("user-edit-form");
    await ef.locator('input[name="active"]').uncheck();
    await ef.locator('button[type="submit"]').click();
    await ef.getByRole("alert").waitFor();

    step("paramètres : refus d'une valeur incohérente puis modification");
    await page.goto(`${BASE}/admin/settings`);
    const sf = page.getByTestId("settings-form");
    await sf.locator('input[name="criticalAfterHours"]').fill("5");
    await sf.locator('button[type="submit"]').first().click();
    await sf.getByRole("alert").waitFor();
    await shot(page, "09-settings-error");
    await sf.locator('input[name="criticalAfterHours"]').fill("48");
    await sf.locator('input[name="lateAfterHours"]').fill("13");
    await sf.locator('button[type="submit"]').first().click();
    await sf.getByRole("status").waitFor({ timeout: 15000 });
    const [setting] = await q<{ value: number }>(`select value from settings where key = 'lateAfterHours'`);
    assert.equal(setting?.value, 13);

    step("exports Excel et PDF");
    await page.goto(`${BASE}/admin/exports`);
    await shot(page, "10-exports");
    for (const kind of ["trees", "waterings", "photos", "students"]) {
      const r = await page.request.get(`${BASE}/api/admin/exports/${kind}`);
      assert.equal(r.status(), 200, kind);
      const buf = await r.body();
      assert.equal(buf.subarray(0, 2).toString(), "PK", `${kind} est un xlsx`);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      if (kind === "trees" || kind === "students") assert.ok(ws.rowCount > 1, `${kind} non vide`);
      if (kind === "students") {
        const all = JSON.stringify(ws.getSheetValues());
        assert.ok(!all.includes(code2) && !all.includes("$2"), "pas de code ni de hash");
      }
    }
    const download = page.waitForEvent("download");
    await page.getByTestId("export-report").click();
    const d = await download;
    const pdfPath = `${SHOTS}/rapport.pdf`;
    await d.saveAs(pdfPath);
    const pdf = await page.request.get(`${BASE}/api/admin/exports/report`);
    const pdfBuf = await pdf.body();
    assert.equal(pdfBuf.subarray(0, 4).toString(), "%PDF");
    assert.ok(pdfBuf.length > 2000, "pdf non vide");

    step("affichage arabe (RTL)");
    await ctx.addCookies([{ name: "lang", value: "ar", url: BASE }]);
    await page.goto(`${BASE}/admin/students/${stu.id}`);
    assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
    await shot(page, "11-student-ar");
    await page.goto(`${BASE}/admin/settings`);
    await shot(page, "12-settings-ar");
    await ctx.addCookies([{ name: "lang", value: "fr", url: BASE }]);

    step("l'utilisateur « équipe » ne voit pas le collège B");
    const tctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const tp = await tctx.newPage();
    await login(tp, teamEmail, teamPw);
    await tp.goto(`${BASE}/admin/students`);
    const listText = await tp.locator("main").innerText();
    assert.ok(listText.includes("Aminata"), "voit son collège");
    assert.ok(!listText.includes("CollègeB"), "ne voit pas le collège B");
    await shot(tp, "13-team-students");
    const r404 = await tp.goto(`${BASE}/admin/students/${data.studentB}`);
    assert.equal(r404?.status(), 404, "fiche d'un autre collège introuvable");
    await tp.goto(`${BASE}/admin/alerts`);
    const alertsText = await tp.locator("main").innerText();
    assert.ok(alertsText.includes(`AC-${String(data.treesA[2]).padStart(4, "0")}`), "voit l'alerte de son collège");
    assert.ok(!alertsText.includes(`AC-${String(data.treesB[0]).padStart(4, "0")}`), "ne voit pas l'alerte du collège B");
    await shot(tp, "14-team-alerts");
    await tp.goto(`${BASE}/admin/users`);
    assert.ok(new URL(tp.url()).searchParams.get("forbidden") === "1", "pas d'accès aux utilisateurs");
    const rExp = await tp.request.get(`${BASE}/api/admin/exports/students`, { maxRedirects: 0 });
    assert.notEqual(rExp.status(), 200, "pas d'accès aux exports");

    step("désactivation d'un collégien");
    await page.goto(`${BASE}/admin/students/${stu.id}`);
    await page.getByTestId("student-active-form").locator('button[type="submit"]').click();
    await page.getByTestId("student-active-form").getByRole("status").waitFor({ timeout: 15000 });
    const [inactive] = await q<{ active: boolean }>(`select active from students where id = $1`, [stu.id]);
    assert.equal(inactive.active, false);

    console.log("\n✔ Test navigateur réussi — captures dans", SHOTS);
  } finally {
    await browser.close();
    await q(`delete from settings where key = 'lateAfterHours'`);
    await pool.end();
  }
}

main().catch((e) => {
  console.error("\n✘ Échec :", e);
  process.exit(1);
});
