import "server-only";
import path from "node:path";
import { existsSync } from "node:fs";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSettings } from "@/lib/settings";
import { getTreeStates } from "@/lib/trees";
import { ageYears } from "@/lib/domain/watering";
import { formatDate, formatNumber, pick, translator, type Lang } from "@/lib/i18n/core";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import { common } from "@/lib/i18n/dict/common";
import { treeCode } from "@/lib/utils";
import { getStudentScores } from "@/lib/scores";

/**
 * Exports pour la Région : Excel (exceljs) et rapport PDF (pdfkit).
 * Les codes de connexion (et leurs hash) ne sont JAMAIS exportés.
 */
export const EXPORT_KINDS = ["trees", "waterings", "photos", "students", "scores", "report"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

type Col = { key: PeopleKey; width?: number; date?: boolean };

async function sheet(lang: Lang, title: PeopleKey, cols: Col[], rows: unknown[][]): Promise<Buffer> {
  const t = translator(adminPeople, lang);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Arbres Connectés";
  wb.created = new Date();
  const ws = wb.addWorksheet(t(title).slice(0, 31), { views: [{ state: "frozen", ySplit: 1, rightToLeft: lang === "ar" }] });
  ws.columns = cols.map((c) => ({
    header: t(c.key),
    width: c.width ?? 16,
    style: c.date ? { numFmt: "yyyy-mm-dd hh:mm" } : {},
  }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EC" } };
  for (const r of rows) ws.addRow(r);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function schoolNames(lang: Lang) {
  return db
    .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr })
    .from(schema.schools)
    .then((rows) => new Map(rows.map((r) => [r.id, pick(lang, r.nameFr, r.nameAr)])));
}

export async function exportTrees(lang: Lang): Promise<Buffer> {
  const t = translator(adminPeople, lang);
  const c = translator(common, lang);
  const [states, names, counts] = await Promise.all([
    getTreeStates(),
    schoolNames(lang),
    db
      .select({ treeId: schema.waterings.treeId, n: sql<number>`count(*)::int` })
      .from(schema.waterings)
      .groupBy(schema.waterings.treeId),
  ]);
  const count = new Map(counts.map((r) => [r.treeId, r.n]));
  const status = { alive: t("statusAlive"), dead: t("statusDead"), replaced: t("statusReplaced") };
  const health = { green: c("healthGreen"), orange: c("healthOrange"), red: c("healthRed"), dead: c("healthDead") };
  return sheet(
    lang,
    "exTrees",
    [
      { key: "colCode", width: 10 },
      { key: "colSchool", width: 30 },
      { key: "colSpecies", width: 16 },
      { key: "colTreeStatus", width: 12 },
      { key: "colHealth", width: 20 },
      { key: "colPlantedAt", date: true, width: 18 },
      { key: "colLastWatered", date: true, width: 18 },
      { key: "colWateringCount", width: 14 },
      { key: "colHeight", width: 12 },
      { key: "colSponsors", width: 10 },
    ],
    states.map((s) => [
      s.code,
      names.get(s.schoolId) ?? "",
      pick(lang, s.speciesFr, s.speciesAr),
      status[s.status],
      health[s.health],
      s.plantedAt,
      s.lastWateredAt,
      count.get(s.id) ?? 0,
      s.lastHeightCm,
      s.sponsorCount,
    ]),
  );
}

export async function exportWaterings(lang: Lang): Promise<Buffer> {
  const t = translator(adminPeople, lang);
  const names = await schoolNames(lang);
  const rows = await db
    .select({
      treeId: schema.waterings.treeId,
      schoolId: schema.trees.schoolId,
      wateredAt: schema.waterings.wateredAt,
      liters: schema.waterings.liters,
      offline: schema.waterings.offline,
      sFirst: schema.students.firstName,
      sLast: schema.students.lastName,
      staffName: schema.staffUsers.name,
    })
    .from(schema.waterings)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.waterings.treeId))
    .leftJoin(schema.students, eq(schema.students.id, schema.waterings.studentId))
    .leftJoin(schema.staffUsers, eq(schema.staffUsers.id, schema.waterings.staffId))
    .orderBy(desc(schema.waterings.wateredAt));
  return sheet(
    lang,
    "exWaterings",
    [
      { key: "colCode", width: 10 },
      { key: "colSchool", width: 30 },
      { key: "colDate", date: true, width: 18 },
      { key: "colBy", width: 26 },
      { key: "colLiters", width: 10 },
      { key: "colOffline", width: 10 },
    ],
    rows.map((r) => [
      treeCode(r.treeId),
      names.get(r.schoolId) ?? "",
      r.wateredAt,
      r.sFirst ? `${r.sFirst} ${r.sLast}` : r.staffName ? t("teamMember", { name: r.staffName }) : "",
      r.liters,
      r.offline ? t("yes") : t("no"),
    ]),
  );
}

export async function exportPhotos(lang: Lang): Promise<Buffer> {
  const t = translator(adminPeople, lang);
  const names = await schoolNames(lang);
  const appUrl = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  const rows = await db
    .select({
      treeId: schema.monthlyPhotos.treeId,
      schoolId: schema.trees.schoolId,
      month: schema.monthlyPhotos.month,
      heightCm: schema.monthlyPhotos.heightCm,
      photo: schema.monthlyPhotos.photo,
      createdAt: schema.monthlyPhotos.createdAt,
      sFirst: schema.students.firstName,
      sLast: schema.students.lastName,
      staffName: schema.staffUsers.name,
    })
    .from(schema.monthlyPhotos)
    .innerJoin(schema.trees, eq(schema.trees.id, schema.monthlyPhotos.treeId))
    .leftJoin(schema.students, eq(schema.students.id, schema.monthlyPhotos.studentId))
    .leftJoin(schema.staffUsers, eq(schema.staffUsers.id, schema.monthlyPhotos.staffId))
    .orderBy(asc(schema.monthlyPhotos.treeId), asc(schema.monthlyPhotos.month));
  return sheet(
    lang,
    "exPhotos",
    [
      { key: "colCode", width: 10 },
      { key: "colSchool", width: 30 },
      { key: "colMonth", width: 10 },
      { key: "colHeight", width: 12 },
      { key: "colBy", width: 26 },
      { key: "colDate", date: true, width: 18 },
      { key: "colPhoto", width: 60 },
    ],
    rows.map((r) => [
      treeCode(r.treeId),
      names.get(r.schoolId) ?? "",
      r.month,
      r.heightCm,
      r.sFirst ? `${r.sFirst} ${r.sLast}` : r.staffName ? t("teamMember", { name: r.staffName }) : "",
      r.createdAt,
      `${appUrl}/photos/${r.photo}`,
    ]),
  );
}

export async function exportStudents(lang: Lang): Promise<Buffer> {
  const t = translator(adminPeople, lang);
  const names = await schoolNames(lang);
  // Sélection explicite des colonnes : ni code ni hash.
  const rows = await db
    .select({
      firstName: schema.students.firstName,
      lastName: schema.students.lastName,
      className: schema.students.className,
      schoolId: schema.students.schoolId,
      whatsapp: schema.students.whatsapp,
      lang: schema.students.lang,
      active: schema.students.active,
      waFailedAt: schema.students.whatsappFailedAt,
      createdAt: schema.students.createdAt,
      trees: sql<number>`(select count(*)::int from sponsorships sp where sp.student_id = ${schema.students.id} and sp.starts_at <= now() and (sp.ends_at is null or sp.ends_at > now()))`,
      push: sql<number>`(select count(*)::int from push_subscriptions ps where ps.student_id = ${schema.students.id})`,
    })
    .from(schema.students)
    .orderBy(asc(schema.students.schoolId), asc(schema.students.lastName), asc(schema.students.firstName));
  return sheet(
    lang,
    "exStudents",
    [
      { key: "lastName", width: 18 },
      { key: "firstName", width: 18 },
      { key: "className", width: 10 },
      { key: "colSchool", width: 30 },
      { key: "whatsapp", width: 16 },
      { key: "prefLang", width: 10 },
      { key: "treesCount", width: 8 },
      { key: "notifications", width: 24 },
      { key: "status", width: 10 },
      { key: "colCreatedAt", date: true, width: 18 },
    ],
    rows.map((r) => [
      r.lastName,
      r.firstName,
      r.className ?? "",
      names.get(r.schoolId) ?? "",
      `+${r.whatsapp}`,
      r.lang === "ar" ? t("langAr") : t("langFr"),
      r.trees,
      [r.waFailedAt ? t("notifWaFailed") : null, r.push === 0 ? t("notifNoPush") : null].filter(Boolean).join(", ") || t("notifOk"),
      r.active ? t("active") : t("inactive"),
      r.createdAt,
    ]),
  );
}

// ─── Rapport PDF ─────────────────────────────────────────────────────────────

/** Police embarquée (Poppins) : pas de dépendance aux polices standard de pdfkit. */
function fontPath(weight: 400 | 600): string | null {
  const p = path.join(process.cwd(), "node_modules", "@fontsource", "poppins", "files", `poppins-latin-${weight}-normal.woff`);
  return existsSync(p) ? p : null;
}

/**
 * Rapport de synthèse pour la Région — en FRANÇAIS uniquement :
 * pdfkit ne façonne pas l'arabe (lettres non liées, ordre inversé).
 */
export async function exportReport(): Promise<Buffer> {
  const lang: Lang = "fr";
  const t = translator(adminPeople, lang);
  const c = translator(common, lang);
  const settings = await getSettings();
  const now = new Date();
  const [states, schools, wTotals, photos, sponsors] = await Promise.all([
    getTreeStates(undefined, settings),
    db.select().from(schema.schools).orderBy(asc(schema.schools.nameFr)),
    db
      .select({
        schoolId: schema.trees.schoolId,
        total: sql<number>`count(*)::int`,
        last30: sql<number>`(count(*) filter (where ${schema.waterings.wateredAt} > now() - interval '30 days'))::int`,
      })
      .from(schema.waterings)
      .innerJoin(schema.trees, eq(schema.trees.id, schema.waterings.treeId))
      .groupBy(schema.trees.schoolId),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.monthlyPhotos),
    db
      .select({ schoolId: schema.students.schoolId, n: sql<number>`count(distinct ${schema.students.id})::int` })
      .from(schema.students)
      .innerJoin(schema.sponsorships, eq(schema.sponsorships.studentId, schema.students.id))
      .where(
        sql`${schema.students.active} and ${schema.sponsorships.startsAt} <= now() and (${schema.sponsorships.endsAt} is null or ${schema.sponsorships.endsAt} > now())`,
      )
      .groupBy(schema.students.schoolId),
  ]);

  const alive = states.filter((s) => s.status === "alive");
  const deadCount = states.length - alive.length;
  const survival = states.length ? (alive.length / states.length) * 100 : 0;
  const co2 = alive.reduce((sum, s) => sum + s.co2KgPerYear * ageYears(s.plantedAt, now), 0);
  const wBySchool = new Map(wTotals.map((w) => [w.schoolId, w]));
  const spBySchool = new Map(sponsors.map((s) => [s.schoolId, s.n]));
  const n = (v: number, d = 0) => formatNumber(v, lang, d);
  const health = (list: typeof alive, h: "green" | "orange" | "red") => list.filter((s) => s.health === h).length;

  const regular = fontPath(400);
  const bold = fontPath(600);
  const doc = new PDFDocument({ size: "A4", margin: 48, ...(regular ? { font: regular } : {}), info: { Title: t("rpTitle") } });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  if (regular) doc.registerFont("r", regular);
  if (bold) doc.registerFont("b", bold);
  const R = regular ? "r" : "Helvetica";
  const B = bold ? "b" : "Helvetica-Bold";
  const green = "#15803d";

  doc.font(B).fontSize(18).fillColor(green).text(t("rpTitle"));
  doc.font(R).fontSize(10).fillColor("#555").text(t("rpGenerated", { date: formatDate(now, lang, true, settings.timezone) }));
  doc.moveDown(1.2);

  // Chiffres clés : grille de tuiles 3 × 3
  doc.font(B).fontSize(13).fillColor("#111").text(t("rpKeyFigures"));
  doc.moveDown(0.5);
  const tiles: [string, string][] = [
    [t("rpSchools"), n(schools.length)],
    [t("rpTreesAlive"), n(alive.length)],
    [t("rpTreesDead"), n(deadCount)],
    [t("rpSurvival"), `${n(survival, 1)} %`],
    [t("rpSponsors"), n(sponsors.reduce((a, s) => a + s.n, 0))],
    [t("rpUnsponsored"), n(alive.filter((s) => s.sponsorCount === 0).length)],
    [t("rpWaterings"), n(wTotals.reduce((a, w) => a + w.total, 0))],
    [t("rpWaterings30"), n(wTotals.reduce((a, w) => a + w.last30, 0))],
    [t("rpPhotos"), n(photos[0]?.n ?? 0)],
    [t("rpCo2"), n(co2, 1)],
  ];
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const tileW = (width - 2 * 10) / 3;
  const tileH = 52;
  let y = doc.y;
  tiles.forEach(([label, value], i) => {
    const col = i % 3;
    if (i > 0 && col === 0) y += tileH + 10;
    const x = left + col * (tileW + 10);
    doc.roundedRect(x, y, tileW, tileH, 6).fillAndStroke("#f0faf3", "#cfe9d7");
    doc.fillColor(green).font(B).fontSize(16).text(value, x + 10, y + 8, { width: tileW - 20 });
    doc.fillColor("#444").font(R).fontSize(8.5).text(label, x + 10, y + 32, { width: tileW - 20 });
  });
  doc.y = y + tileH + 16;
  doc.x = left;

  // État des arbres vivants
  doc.font(B).fontSize(13).fillColor("#111").text(t("rpHealth"), left);
  doc.font(R).fontSize(10).fillColor("#333");
  doc.text(
    `${c("healthGreen")} : ${n(health(alive, "green"))}    ${c("healthOrange")} : ${n(health(alive, "orange"))}    ${c("healthRed")} : ${n(health(alive, "red"))}`,
    left,
  );
  doc.moveDown(1);

  // Détail par collège
  doc.font(B).fontSize(13).fillColor("#111").text(t("rpBySchool"), left);
  doc.moveDown(0.4);
  const cols: { label: string; w: number }[] = [
    { label: t("colSchool"), w: 0.3 },
    { label: t("rpTreesAlive"), w: 0.1 },
    { label: c("healthGreen"), w: 0.1 },
    { label: c("healthOrange"), w: 0.1 },
    { label: c("healthRed"), w: 0.1 },
    { label: t("rpSponsors"), w: 0.1 },
    { label: t("rpW30Short"), w: 0.1 },
    { label: t("rpAvgHeight"), w: 0.1 },
  ];
  const drawRow = (cells: string[], header = false) => {
    const rowH = header ? 30 : 20;
    if (doc.y + rowH > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const top = doc.y;
    if (header) doc.rect(left, top, width, rowH).fill("#e8f5ec");
    let x = left;
    cells.forEach((cell, i) => {
      const w = cols[i].w * width;
      doc.fillColor(header ? "#14532d" : "#222").font(header ? B : R).fontSize(header ? 7.5 : 8.5)
        .text(cell, x + 3, top + 5, { width: w - 6, height: rowH - 6, ellipsis: true, align: i === 0 ? "left" : "right" });
      x += w;
    });
    doc.moveTo(left, top + rowH).lineTo(left + width, top + rowH).strokeColor("#e5e7eb").lineWidth(0.5).stroke();
    doc.y = top + rowH;
  };
  drawRow(cols.map((c2) => c2.label), true);
  for (const s of schools) {
    const list = alive.filter((a) => a.schoolId === s.id);
    const heights = list.map((a) => a.lastHeightCm).filter((h): h is number => h != null);
    drawRow([
      s.nameFr,
      n(list.length),
      n(health(list, "green")),
      n(health(list, "orange")),
      n(health(list, "red")),
      n(spBySchool.get(s.id) ?? 0),
      n(wBySchool.get(s.id)?.last30 ?? 0),
      heights.length ? n(heights.reduce((a, h) => a + h, 0) / heights.length, 1) : "—",
    ]);
  }

  doc.end();
  return done;
}

/** Classement des parrains (score de régularité) : sert à désigner les gagnants des prix. */
export async function exportScores(lang: Lang): Promise<Buffer> {
  const [rows, names] = await Promise.all([getStudentScores(null, await getSettings()), schoolNames(lang)]);
  return sheet(
    lang,
    "exScores",
    [
      { key: "scoresRank", width: 8 },
      { key: "scoresStudent", width: 28 },
      { key: "colSchool", width: 30 },
      { key: "scoresWaterings", width: 12 },
      { key: "scoresOnTime", width: 10 },
      { key: "scoresRegularity", width: 12 },
      { key: "scoresPhotos", width: 10 },
      { key: "scoresPoints", width: 10 },
    ],
    rows.map((r) => [
      r.rank,
      `${r.firstName} ${r.lastName}`,
      names.get(r.schoolId) ?? "",
      r.totals.waterings,
      r.totals.onTime,
      r.totals.regularity, // en %
      r.totals.photos,
      r.totals.points,
    ]),
  );
}
