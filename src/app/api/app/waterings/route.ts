import { isSameOriginRequest } from "@/lib/request";
import { waterAsCurrentStudent, type WaterResult } from "@/lib/watering-service";

/**
 * Envoi d'un arrosage (POST multipart) — utilisé par la file hors-ligne de la PWA.
 * Même logique que l'action serveur : src/lib/watering-service.ts.
 * Champs : token, liters (facultatif), clientUuid, clientTime (ISO), photo (facultative).
 */

const STATUS: Record<string, number> = {
  unauthorized: 401,
  invalid: 400,
  not_found: 404,
  not_sponsor: 403,
  too_soon: 409,
  dead: 409,
  photo_too_large: 413,
  photo_bad_type: 400,
  error: 500,
};

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  // File hors-ligne uniquement : l'identifiant d'envoi est obligatoire (audit F-06)
  if (!form.get("clientUuid")) {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  const photo = form.get("photo");
  let result: WaterResult;
  try {
    result = await waterAsCurrentStudent({
      token: form.get("token"),
      liters: form.get("liters"),
      clientUuid: form.get("clientUuid"),
      clientTime: form.get("clientTime"),
      photo: photo instanceof File ? photo : null,
    });
  } catch (e) {
    console.error("waterings POST", e);
    result = { ok: false, error: "error" };
  }
  return Response.json(result, { status: result.ok ? 200 : (STATUS[result.error] ?? 400) });
}
