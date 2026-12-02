import "server-only";
import { headers } from "next/headers";
import { db, schema } from "@/db";

type Actor = { kind: "staff" | "student"; id: number } | null;

/** Enregistre une action dans le journal (qui a fait quoi, et quand). */
export async function audit(
  actor: Actor,
  action: string,
  entity: string,
  entityId: number | null,
  data?: Record<string, unknown>,
) {
  let ip: string | null = null;
  try {
    const h = await headers();
    ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? null)?.trim() ?? null;
  } catch {
    // hors requête (script, moteur d'alertes)
  }
  await db.insert(schema.auditLog).values({
    actorKind: actor?.kind ?? null,
    actorId: actor?.id ?? null,
    action,
    entity,
    entityId,
    data: data ?? null,
    ip,
  });
}
