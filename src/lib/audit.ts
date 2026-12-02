import "server-only";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { ipFromHeaders } from "@/lib/request";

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
    ip = ipFromHeaders(await headers());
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
