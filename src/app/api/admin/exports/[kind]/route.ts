import { z } from "zod";
import { requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { getLang } from "@/lib/i18n/server";
import {
  EXPORT_KINDS, exportPhotos, exportReport, exportScores, exportStudents, exportTrees, exportWaterings, type ExportKind,
} from "@/lib/people/exports";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Téléchargement des exports (admin et plus). Chaque export est journalisé. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const u = await requireStaff("admin");
  const parsed = z.enum(EXPORT_KINDS).safeParse((await ctx.params).kind);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const kind: ExportKind = parsed.data;
  const lang = await getLang();

  const build: Record<ExportKind, () => Promise<Buffer>> = {
    trees: () => exportTrees(lang),
    waterings: () => exportWaterings(lang),
    photos: () => exportPhotos(lang),
    students: () => exportStudents(lang),
    scores: () => exportScores(lang),
    report: () => exportReport(),
  };
  const body = await build[kind]();
  await audit({ kind: "staff", id: u.id }, "export", kind, null);

  const day = new Date().toISOString().slice(0, 10);
  const pdf = kind === "report";
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": pdf ? "application/pdf" : XLSX,
      "Content-Disposition": `attachment; filename="arbres-connectes-${kind}-${day}.${pdf ? "pdf" : "xlsx"}"`,
      "Cache-Control": "no-store",
    },
  });
}
