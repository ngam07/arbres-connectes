/**
 * Planche PDF d'étiquettes QR (A4, 3 × 4 par page) à imprimer et fixer sur les arbres.
 *   GET /api/admin/trees/qr-pdf?ids=1,2,3   (ou ?ids=1&ids=2)
 *   GET /api/admin/trees/qr-pdf?schoolId=4
 * Chaque étiquette : QR code vers `${APP_URL}/t/<jeton secret>`, code AC-0001, espèce, collège.
 */
import path from "node:path";
import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { treeScope } from "@/lib/admin-core/scope";
import { treeCode } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LABELS = 600;

const Query = z.union([
  z.object({ ids: z.array(z.number().int().positive()).min(1).max(MAX_LABELS), schoolId: z.undefined() }),
  z.object({ ids: z.undefined(), schoolId: z.number().int().positive() }),
]);

// Polices auto-hébergées (paquets @fontsource) — WOFF lu par pdfkit/fontkit.
// Lecture avec chemins littéraux : le traçage de Next.js (sortie « standalone ») inclut exactement ces fichiers.
// Chargées une seule fois ; en cas d'absence, repli sur Helvetica et pas d'arabe.
function loadFont(read: () => Buffer): Buffer | null {
  try {
    return read();
  } catch {
    return null;
  }
}
const FONTS = {
  latin: loadFont(() => readFileSync(path.join(process.cwd(), "node_modules/@fontsource/poppins/files/poppins-latin-400-normal.woff"))),
  latinBold: loadFont(() => readFileSync(path.join(process.cwd(), "node_modules/@fontsource/poppins/files/poppins-latin-700-normal.woff"))),
  arabic: loadFont(() => readFileSync(path.join(process.cwd(), "node_modules/@fontsource/tajawal/files/tajawal-arabic-700-normal.woff"))),
};

/**
 * pdfkit façonne correctement l'arabe (lettres liées, ordre des mots) avec la fonction OpenType « rtla »,
 * mais SEULEMENT pour un texte entièrement arabe sur une ligne (vérifié visuellement).
 * Un texte mélangé (chiffres, lettres latines) serait mal ordonné : on ne l'imprime pas.
 */
const PURE_ARABIC = /^[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿\s]+$/;
const printableArabic = (s: string) => PURE_ARABIC.test(s.trim()) && !/[٠-٩۰-۹]/.test(s);

function parseQuery(url: URL) {
  const rawIds = url.searchParams.getAll("ids").flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
  const schoolId = url.searchParams.get("schoolId");
  return Query.safeParse({
    ids: rawIds.length ? rawIds.map((v) => (/^\d{1,9}$/.test(v) ? Number(v) : NaN)) : undefined,
    schoolId: !rawIds.length && schoolId ? (/^\d{1,9}$/.test(schoolId) ? Number(schoolId) : NaN) : undefined,
  });
}

export async function GET(req: Request) {
  const user = await requireStaff("team");
  const url = new URL(req.url);
  const q = parseQuery(url);
  if (!q.success) return new Response("Bad request", { status: 400 });

  // Périmètre : un membre « team » n'imprime que les arbres de ses collèges.
  const where = and(
    treeScope(user),
    eq(schema.trees.status, "alive"),
    q.data.ids ? inArray(schema.trees.id, q.data.ids) : eq(schema.trees.schoolId, q.data.schoolId!),
  );
  const rows = await db
    .select({
      id: schema.trees.id,
      qrToken: schema.trees.qrToken,
      speciesFr: schema.species.nameFr,
      speciesAr: schema.species.nameAr,
      schoolFr: schema.schools.nameFr,
      schoolAr: schema.schools.nameAr,
    })
    .from(schema.trees)
    .innerJoin(schema.species, eq(schema.species.id, schema.trees.speciesId))
    .innerJoin(schema.schools, eq(schema.schools.id, schema.trees.schoolId))
    .where(where)
    .orderBy(asc(schema.trees.id))
    .limit(MAX_LABELS);
  if (!rows.length) return new Response("Not found", { status: 404 });

  const base = (process.env.APP_URL ?? url.origin).replace(/\/+$/, "");
  const pdf = await buildSheet(rows, base);
  const name = rows.length === 1 ? `qr-${treeCode(rows[0].id)}.pdf` : `qr-arbres-${treeCode(rows[0].id)}-${treeCode(rows[rows.length - 1].id)}.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

type Label = { id: number; qrToken: string; speciesFr: string; speciesAr: string; schoolFr: string; schoolAr: string };

// Mise en page A4 (points PDF : 595 × 842)
const PAGE = { w: 595.28, h: 841.89, margin: 24 };
const GRID = { cols: 3, rows: 4 };

async function buildSheet(labels: Label[], base: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false, info: { Title: "Arbres Connectés — QR" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const hasFonts = !!(FONTS.latin && FONTS.latinBold);
  const hasArabic = !!FONTS.arabic;
  if (FONTS.latin && FONTS.latinBold) {
    doc.registerFont("latin", FONTS.latin);
    doc.registerFont("latinBold", FONTS.latinBold);
  }
  if (FONTS.arabic) doc.registerFont("arabic", FONTS.arabic);
  const fLatin = hasFonts ? "latin" : "Helvetica";
  const fBold = hasFonts ? "latinBold" : "Helvetica-Bold";

  const cw = (PAGE.w - PAGE.margin * 2) / GRID.cols;
  const ch = (PAGE.h - PAGE.margin * 2) / GRID.rows;
  const perPage = GRID.cols * GRID.rows;

  /** Écrit une ligne centrée ; réduit la taille si besoin, sinon tronque. */
  function line(text: string, font: string, size: number, x: number, y: number, w: number, color: string, rtl = false) {
    doc.font(font).fillColor(color);
    const opts = rtl ? { features: ["rtla" as const] } : {};
    let s = size;
    doc.fontSize(s);
    while (s > 6.5 && doc.widthOfString(text, opts) > w) doc.fontSize((s -= 0.5));
    let out = text;
    if (doc.widthOfString(out, opts) > w) {
      if (rtl) return; // pas de troncature en arabe (risque de mauvais rendu) : on n'affiche rien
      while (out.length > 1 && doc.widthOfString(out + "…") > w) out = out.slice(0, -1);
      out += "…";
    }
    const tw = doc.widthOfString(out, opts);
    doc.text(out, x + (w - tw) / 2, y, { lineBreak: false, ...opts });
  }

  labels.forEach((l, i) => {
    if (i % perPage === 0) doc.addPage();
    const col = (i % perPage) % GRID.cols;
    const row = Math.floor((i % perPage) / GRID.cols);
    const x = PAGE.margin + col * cw;
    const y = PAGE.margin + row * ch;

    // Traits de découpe discrets
    doc.save().lineWidth(0.5).dash(3, { space: 3 }).strokeColor("#c7d2cc").rect(x, y, cw, ch).stroke().restore();

    // QR code vectoriel (net à l'impression)
    const qr = QRCode.create(`${base}/t/${l.qrToken}`, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const qrSize = 104;
    const cell = qrSize / n;
    const qx = x + (cw - qrSize) / 2;
    const qy = y + 10;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.modules.get(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.05, cell + 0.05);
      }
    }
    doc.fillColor("#000000").fill();

    const inner = cw - 20;
    const tx = x + 10;
    let ty = qy + qrSize + 4;
    line(treeCode(l.id), fBold, 20, tx, ty, inner, "#14281d");
    ty += 25;
    line(l.speciesFr, fBold, 11, tx, ty, inner, "#166534");
    ty += 14;
    if (hasArabic && printableArabic(l.speciesAr)) {
      line(l.speciesAr, "arabic", 11, tx, ty, inner, "#166534", true);
      ty += 14;
    }
    line(l.schoolFr, fLatin, 8.5, tx, ty, inner, "#4b5563");
    ty += 12.5; // l'arabe est plus haut que le latin : un peu d'air entre les deux noms
    if (hasArabic && printableArabic(l.schoolAr)) line(l.schoolAr, "arabic", 9, tx, ty, inner, "#4b5563", true);
  });

  doc.end();
  return done;
}
