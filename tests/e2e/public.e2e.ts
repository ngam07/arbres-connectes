/**
 * Test navigateur du site public (Chrome réel, via playwright-core).
 *   BASE_URL=http://localhost:3104 npx tsx tests/e2e/public.e2e.ts
 *
 * Pour chaque page, en français et en arabe, sur ordinateur (1440×900) et mobile (390×844) :
 * - la page répond 200, sans erreur JavaScript ;
 * - aucun nom de famille ni numéro WhatsApp de collégien n'apparaît dans le HTML ;
 * - pas de débordement horizontal ; sens d'écriture correct ;
 * - sur les cartes, les repères de collèges et les arbres sont bien placés.
 * Captures dans /tmp/shots-public/.
 */
import "dotenv/config";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright-core";
import { Pool } from "pg";

const BASE = process.env.BASE_URL ?? "http://localhost:3104";
const OUT = "/tmp/shots-public";
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const;

type Secrets = { lastNames: string[]; fullNames: string[]; phones: string[] };

async function loadSecrets(pool: Pool): Promise<Secrets> {
  const { rows } = await pool.query<{ first_name: string; last_name: string; whatsapp: string }>(
    "select first_name, last_name, whatsapp from students",
  );
  return {
    // Noms de famille de 4 lettres ou plus (les plus courts donneraient de faux positifs)
    lastNames: [...new Set(rows.map((r) => r.last_name.trim()).filter((n) => n.length >= 4))],
    fullNames: [...new Set(rows.map((r) => `${r.first_name} ${r.last_name}`))],
    phones: [...new Set(rows.flatMap((r) => [r.whatsapp, r.whatsapp.slice(-8)]))],
  };
}

function findLeaks(html: string, s: Secrets): string[] {
  const leaks: string[] = [];
  for (const n of s.fullNames) if (html.includes(n)) leaks.push(`nom complet « ${n} »`);
  for (const n of s.lastNames) {
    const re = new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "u");
    if (re.test(html)) leaks.push(`nom de famille « ${n} »`);
  }
  for (const p of s.phones) if (html.includes(p)) leaks.push(`numéro « ${p} »`);
  return leaks;
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const secrets = await loadSecrets(pool);
  // Un arbre parrainé (fiche complète) et un arbre remplacé (lien vers le nouveau)
  const { rows: [sponsored] } = await pool.query<{ id: number }>(
    "select t.id from trees t join sponsorships s on s.tree_id = t.id where t.status = 'alive' group by t.id having count(*) >= 2 order by t.id limit 1",
  );
  const { rows: [replaced] } = await pool.query<{ id: number }>("select replaces_tree_id as id from trees where replaces_tree_id is not null order by id limit 1");
  const { rows: [school] } = await pool.query<{ id: number }>("select id from schools where active order by id limit 1");
  await pool.end();

  const code = (id: number) => `AC-${String(id).padStart(4, "0")}`;
  const pages: { name: string; path: string; map?: boolean }[] = [
    { name: "accueil", path: "/", map: true },
    { name: "carte", path: "/carte", map: true },
    { name: "colleges", path: "/colleges" },
    { name: "college", path: `/colleges/${school.id}`, map: true },
    { name: "arbre", path: `/arbres/${code(sponsored.id)}` },
  ];
  if (replaced) pages.push({ name: "arbre-remplace", path: `/arbres/${code(replaced.id)}` });

  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  const failures: string[] = [];

  for (const lang of ["fr", "ar"] as const) {
    for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: vpName === "mobile" ? 2 : 1 });
      await ctx.addCookies([{ name: "lang", value: lang, url: BASE }]);
      for (const p of pages) {
        const page: Page = await ctx.newPage();
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        const label = `${p.name} ${lang} ${vpName}`;
        const res = await page.goto(BASE + p.path, { waitUntil: "domcontentloaded" });
        if (res?.status() !== 200) failures.push(`${label} : HTTP ${res?.status()}`);

        if (p.map) {
          try {
            await page.waitForSelector(".school-pin", { timeout: 15000 });
            await page.waitForSelector("path.tree-dot", { timeout: 15000 });
            await page.waitForTimeout(1500); // fin de l'animation de cadrage
            const pins = await page.locator(".school-pin").count();
            const dots = await page.locator("path.tree-dot").count();
            if (!pins || !dots) failures.push(`${label} : carte sans repères (${pins} collèges, ${dots} arbres)`);
            // Les repères doivent être dans la zone visible de la carte
            const inside = await page.evaluate(() => {
              const map = document.querySelector(".leaflet-container")!.getBoundingClientRect();
              return [...document.querySelectorAll(".school-pin")].every((el) => {
                const r = el.getBoundingClientRect();
                return r.left >= map.left - 1 && r.right <= map.right + 1 && r.top >= map.top - 1 && r.bottom <= map.bottom + 1;
              });
            });
            if (!inside) failures.push(`${label} : un repère de collège est hors de la carte`);
          } catch {
            failures.push(`${label} : la carte ne s'est pas affichée`);
          }
        } else {
          await page.waitForLoadState("load");
        }

        const html = await page.content();
        for (const leak of findLeaks(html, secrets)) failures.push(`${label} : FUITE ${leak}`);

        const dir = await page.evaluate(() => document.documentElement.dir);
        if (dir !== (lang === "ar" ? "rtl" : "ltr")) failures.push(`${label} : dir=${dir}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 1) failures.push(`${label} : débordement horizontal de ${overflow}px`);
        if (errors.length) failures.push(`${label} : erreurs JS ${errors.join(" | ")}`);

        // Fait défiler la page pour charger les images différées avant la capture
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 700) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 60));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${OUT}/${p.name}-${lang}-${vpName}.png`, fullPage: true });
        console.log(`✔ ${label}`);
        await page.close();
      }
      await ctx.close();
    }
  }
  await browser.close();

  if (failures.length) {
    console.error(`\n✘ ${failures.length} problème(s) :\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`\n✔ Tout est bon — captures dans ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
