import { readPhoto } from "@/lib/uploads";
import { readSession } from "@/lib/auth/session";

/**
 * Sert les photos (compressées, sans métadonnées).
 * - photos mensuelles et d'arbres : publiques (site public) ;
 * - photos d'arrosage : réservées aux personnes connectées (console ou collégien),
 *   car elles peuvent montrer des élèves (audit F-11).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const name = path.join("/");
  const isPrivate = name.startsWith("waterings/");
  if (isPrivate && !(await readSession("staff")) && !(await readSession("student"))) {
    return new Response("Not found", { status: 404 });
  }
  const data = await readPhoto(name);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": isPrivate ? "private, max-age=86400" : "public, max-age=31536000, immutable",
    },
  });
}
