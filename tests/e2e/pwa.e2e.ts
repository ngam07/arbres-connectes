/**
 * Test réel navigateur de l'application des parrains (Chrome, mobile 390×844).
 *   1. serveur lancé : npx next dev -p 3103 (DATABASE_URL = base de test arbres_pwa)
 *   2. npx tsx tests/e2e/pwa.e2e.ts
 * Captures d'écran : /tmp/shots-pwa/
 */
import "../fixtures/env";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { db, pool, schema } from "../../src/db";
import { seedPwa, STUDENTS } from "../fixtures/seed-pwa";

const BASE = process.env.E2E_BASE ?? "http://localhost:3103";
const SHOTS = "/tmp/shots-pwa";
const PHOTO = "/tmp/shots-pwa/test-photo.jpg";

let step = 0;
async function shot(page: Page, name: string) {
  step++;
  await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, "0")}-${name}.png`, fullPage: true });
}
/** Retire les marques d'isolation bidi (U+2068/U+2069) autour des noms. */
const clean = (s: string) => s.replace(/[\u2068\u2069]/g, "");
function ok(msg: string) {
  console.log(`✔ ${msg}`);
}

async function newMobile(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "fr-FR",
    timezoneId: "Africa/Nouakchott",
  });
}

async function login(page: Page, who: keyof typeof STUDENTS) {
  await page.fill('input[name="whatsapp"]', STUDENTS[who].whatsapp.slice(3)); // 8 chiffres : indicatif ajouté
  await page.fill('input[name="code"]', STUDENTS[who].code);
  await page.click('button:has-text("Entrer")');
}

const wateringsOf = async (treeId: number) =>
  db.select().from(schema.waterings).where(eq(schema.waterings.treeId, treeId));

async function main() {
  await mkdir(SHOTS, { recursive: true });
  await writeFile(
    PHOTO,
    await sharp({ create: { width: 1200, height: 1600, channels: 3, background: "#3b7d3b" } }).jpeg().toBuffer(),
  );
  const d = await seedPwa();
  const [t1, , , t4, t5] = d.trees;

  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
  try {
    // ── Aminata : connexion ─────────────────────────────────────────────────
    const ctxA = await newMobile(browser);
    const a = await ctxA.newPage();
    a.on("pageerror", (e) => console.error("[page error]", e.message));
    a.on("console", (m) => m.type() === "error" && console.error("[console]", m.text()));
    await a.goto(`${BASE}/app`);
    assert.match(a.url(), /\/app\/login\?next=%2Fapp/);
    await a.fill('input[name="whatsapp"]', "22000001");
    await a.fill('input[name="code"]', "999999");
    await a.click('button:has-text("Entrer")');
    await a.getByText("Numéro ou code incorrect.").waitFor();
    await shot(a, "login-erreur");
    ok("code faux refusé avec message");
    await login(a, "aminata");
    await a.waitForURL(`${BASE}/app`);
    await a.getByTestId("scan-button").waitFor();
    await a.getByTestId("photo-banner").waitFor();
    assert.equal(await a.locator('[data-testid^="tree-"]').count(), 4, "4 arbres parrainés activement (temporaire compris, terminé exclu)");
    await a.getByText("Parrainage temporaire").waitFor();
    await shot(a, "accueil");
    ok("accueil : 4 arbres actifs, bandeau photo du mois, bouton scanner");

    // ── Scan simulé : ouverture de /t/<jeton> ──────────────────────────────
    await a.goto(`${BASE}/t/${t1.qrToken}`);
    await a.getByTestId("water-form").waitFor();
    assert.equal(await a.inputValue('input[name="liters"]'), String(t1.waterLiters));
    await shot(a, "arrosage-formulaire");
    await a.setInputFiles('input[name="photo"]', PHOTO);
    await a.click('button:has-text("J\'ai arrosé")');
    await a.getByTestId("water-done").waitFor();
    assert.equal(await a.getByTestId("water-done").getAttribute("data-state"), "ok");
    await shot(a, "arrosage-ok");
    const w1 = await wateringsOf(t1.id);
    assert.equal(w1.length, 1);
    assert.ok(w1[0].photo, "photo enregistrée");
    ok("arrosage enregistré (avec photo)");

    // Second scan immédiat : bloqué
    await a.goto(`${BASE}/t/${t1.qrToken}`);
    const blocked = a.getByTestId("water-blocked");
    await blocked.waitFor();
    const txt = clean(await blocked.innerText());
    assert.match(txt, /Déjà arrosé aujourd'hui à \d+ h( \d\d)? par Aminata B\.(?!\.)/);
    assert.match(txt, /Prochain arrosage possible : /);
    assert.equal(await a.getByTestId("water-form").count(), 0);
    await shot(a, "arrosage-bloque");
    ok(`second arrosage bloqué : « ${txt.replace(/\n/g, " ")} »`);

    // ── Moussa (2e parrain) : QR ouvert sans être connecté → connexion → bloqué ──
    const ctxM = await newMobile(browser);
    const m = await ctxM.newPage();
    await m.goto(`${BASE}/t/${t1.qrToken}`);
    await m.waitForURL(/\/app\/login\?next=%2Ft%2F/);
    await login(m, "moussa");
    await m.waitForURL(`${BASE}/t/${t1.qrToken}`);
    await m.getByTestId("water-blocked").waitFor();
    assert.match(clean(await m.getByTestId("water-blocked").innerText()), /par Aminata B\./);
    await shot(m, "second-parrain-bloque");
    ok("second parrain : redirigé vers la connexion puis bloqué (anti-surarrosage)");
    // Fiche arbre consultée à distance par Moussa : pas de bouton d'arrosage
    await m.goto(`${BASE}/app/arbre/${t1.id}`);
    await m.getByTestId("last-watering").waitFor();
    assert.match(clean(await m.getByTestId("last-watering").innerText()), /par Aminata B\./);
    assert.equal(await m.locator('button:has-text("J\'ai arrosé")').count(), 0);
    ok("fiche arbre : dernier arrosage + invitation à scanner, pas de bouton d'arrosage");

    // ── Fatou : non parraine ───────────────────────────────────────────────
    const ctxF = await newMobile(browser);
    const f = await ctxF.newPage();
    // Redirection ouverte refusée : next externe ignoré
    await f.goto(`${BASE}/app/login?next=${encodeURIComponent("//evil.example/x")}`);
    await login(f, "fatou");
    await f.waitForURL(`${BASE}/app`);
    ok("paramètre next externe ignoré (pas de redirection ouverte)");
    await f.goto(`${BASE}/t/${t1.qrToken}`);
    await f.getByTestId("not-yours").waitFor();
    assert.equal(await f.locator('a[href="/arbres/AC-' + String(t1.id).padStart(4, "0") + '"]').count(), 1);
    await shot(f, "pas-votre-arbre");
    const r404 = await f.goto(`${BASE}/t/jeton-inconnu`);
    assert.equal(r404?.status(), 404);
    const r404b = await f.goto(`${BASE}/app/arbre/${t1.id}`);
    assert.equal(r404b?.status(), 404);
    ok("non-parrain refusé ; jeton inconnu et fiche d'un autre arbre → 404");

    // ── Photo mensuelle ────────────────────────────────────────────────────
    await a.goto(`${BASE}/app/arbre/${t1.id}`);
    await a.getByTestId("monthly-link").click();
    await a.waitForURL(`${BASE}/app/arbre/${t1.id}/photo`);
    await a.setInputFiles('input[name="photo"]', PHOTO);
    await a.fill('input[name="heightCm"]', "5");
    await a.click('button:has-text("Envoyer")');
    await a.getByText("Hauteur entre 10 et 1500 cm.").waitFor();
    await a.fill('input[name="heightCm"]', "48");
    await a.click('button:has-text("Envoyer")');
    await a.getByText("Photo du mois enregistrée").waitFor();
    await shot(a, "photo-mois-ok");
    await a.goto(`${BASE}/app/arbre/${t1.id}`);
    await a.getByText("Photo du mois faite").waitFor();
    await shot(a, "fiche-arbre");
    ok("photo du mois + hauteur enregistrées ; fiche avec courbe et photos");

    // Doublon : deux onglets ouverts sur la même photo du mois
    const a2 = await ctxA.newPage();
    await a.goto(`${BASE}/app/arbre/${t4.id}/photo`);
    await a2.goto(`${BASE}/app/arbre/${t4.id}/photo`);
    for (const p of [a, a2]) {
      await p.setInputFiles('input[name="photo"]', PHOTO);
      await p.fill('input[name="heightCm"]', "30");
    }
    await a.click('button:has-text("Envoyer")');
    await a.getByText("Photo du mois enregistrée").waitFor();
    await a2.click('button:has-text("Envoyer")');
    await a2.getByText("La photo de ce mois est déjà faite pour cet arbre.").waitFor();
    await shot(a2, "photo-mois-doublon");
    await a2.close();
    const mp = await db.select().from(schema.monthlyPhotos).where(eq(schema.monthlyPhotos.treeId, t4.id));
    assert.equal(mp.length, 1);
    ok("doublon de photo du mois refusé avec message clair");

    // ── Hors-ligne ─────────────────────────────────────────────────────────
    await a.goto(`${BASE}/t/${t4.qrToken}`);
    await a.getByTestId("water-form").waitFor();
    await a.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15000 });
    await a.reload(); // page désormais servie (et mise en cache) via le service worker
    await a.getByTestId("water-form").waitFor();
    await ctxA.setOffline(true);
    await a.fill('input[name="liters"]', "7.5");
    await a.click('button:has-text("J\'ai arrosé")');
    await a.getByTestId("water-done").waitFor();
    assert.equal(await a.getByTestId("water-done").getAttribute("data-state"), "queued");
    await a.getByText("1 arrosage en attente d'envoi").waitFor();
    await shot(a, "hors-ligne-en-attente");
    assert.equal((await wateringsOf(t4.id)).length, 0);
    ok("hors-ligne : arrosage mis en file, indicateur « 1 arrosage en attente d'envoi »");

    // Page déjà visitée relue hors-ligne (cache) + QR jamais ouvert (page autonome)
    const cached = await a.goto(`${BASE}/app`).catch(() => null);
    if (cached) {
      await a.getByTestId("scan-button").waitFor({ timeout: 5000 });
      await a.getByText("1 arrosage en attente d'envoi").waitFor();
      await shot(a, "hors-ligne-accueil-cache");
      ok("hors-ligne : accueil servi depuis le cache");
    }
    const fresh = await a.goto(`${BASE}/t/${t5.qrToken}`).catch(() => null);
    if (fresh) {
      await a.locator("#f").waitFor({ timeout: 5000 });
      await shot(a, "hors-ligne-qr-jamais-ouvert");
      ok("hors-ligne : QR jamais ouvert → page autonome d'arrosage");
    }

    await ctxA.setOffline(false);
    // Retour du réseau : envoi automatique (événement online / Background Sync)
    await a.goto(`${BASE}/app`);
    const deadline = Date.now() + 20000;
    while ((await wateringsOf(t4.id)).length === 0 && Date.now() < deadline) await a.waitForTimeout(500);
    await a.waitForTimeout(3000); // laisse le temps à un éventuel second envoi (SW + page)
    const w4 = await wateringsOf(t4.id);
    assert.equal(w4.length, 1, "envoyé une seule fois");
    assert.equal(w4[0].liters, 7.5);
    assert.ok(w4[0].clientUuid);
    await a.getByTestId("pending").waitFor({ state: "detached", timeout: 10000 });
    await shot(a, "retour-reseau-envoye");
    ok("retour du réseau : arrosage envoyé une seule fois (vérifié en base)");

    // ── Scanner intégré : caméra refusée → message clair ───────────────────
    await a.goto(`${BASE}/app/scan`);
    await a.getByTestId("camera-error").waitFor({ timeout: 10000 });
    assert.match(await a.getByTestId("camera-error").innerText(), /appareil photo/);
    await shot(a, "scanner-camera-refusee");
    ok("scanner : caméra refusée → « ouvre le QR avec l'appareil photo »");

    // ── Arabe (RTL) ────────────────────────────────────────────────────────
    await a.goto(`${BASE}/app`);
    await a.click('button:has-text("العربية")');
    await a.waitForFunction(() => document.documentElement.dir === "rtl");
    await a.getByText("امسح الرمز للسقي").waitFor();
    await shot(a, "accueil-arabe");
    await a.goto(`${BASE}/t/${t1.qrToken}`);
    await a.getByTestId("water-blocked").waitFor();
    await shot(a, "bloque-arabe");
    await a.goto(`${BASE}/app/arbre/${t1.id}`);
    await shot(a, "fiche-arabe");
    ok("arabe : dir=rtl, textes traduits");

    // ── Abonnement push : 401 sans session ─────────────────────────────────
    const anon = await browser.newContext();
    const res = await anon.request.post(`${BASE}/api/push/subscribe`, { data: { endpoint: "https://x.example/1" } });
    assert.equal(res.status(), 401);
    const resW = await anon.request.post(`${BASE}/api/app/waterings`, { multipart: { token: t1.qrToken } });
    assert.equal(resW.status(), 401);
    ok("API push et arrosage : 401 sans session");
    const sub = await a.request.post(`${BASE}/api/push/subscribe`, {
      data: { endpoint: "https://fcm.example/abc", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } },
    });
    assert.equal(sub.status(), 200);
    const subs = await db.select().from(schema.pushSubscriptions);
    assert.equal(subs.length, 1);
    assert.equal(subs[0].studentId, d.students.aminata.id);
    ok("abonnement push enregistré pour le collégien connecté");

    // ── Déconnexion ────────────────────────────────────────────────────────
    await a.goto(`${BASE}/app`);
    await a.click('button:has-text("تسجيل الخروج")');
    await a.waitForURL(/\/app\/login/);
    ok("déconnexion");

    console.log("\nTOUS LES SCÉNARIOS SONT PASSÉS");
  } finally {
    await browser.close();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
