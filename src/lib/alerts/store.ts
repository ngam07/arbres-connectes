import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Journal des envois (table `deliveries`) : la RÉSERVATION se fait AVANT l'appel
 * réseau. La clé unique (dedupKey, canal) garantit qu'un même message ne part
 * jamais deux fois, même si deux exécutions tournent en même temps.
 */

type Channel = "whatsapp" | "push" | "email";

/** Marqueur d'une réservation en cours (remplacé par sent/failed juste après l'envoi). */
export const PENDING = "pending";

export type Reservation = {
  alertId: number | null;
  channel: Channel;
  studentId?: number | null;
  staffId?: number | null;
  recipient: string;
  dedupKey: string;
  now: Date;
};

/** Réserve un envoi. Retourne l'id de la ligne, ou null si déjà réservé/envoyé. */
export async function reserve(r: Reservation): Promise<number | null> {
  const rows = await db
    .insert(schema.deliveries)
    .values({
      alertId: r.alertId,
      channel: r.channel,
      studentId: r.studentId ?? null,
      staffId: r.staffId ?? null,
      recipient: r.recipient.slice(0, 300),
      dedupKey: r.dedupKey.slice(0, 160),
      status: "failed", // provisoire : si le processus meurt pendant l'envoi, la ligne reste visible en échec
      error: PENDING,
      createdAt: r.now,
    })
    .onConflictDoNothing()
    .returning({ id: schema.deliveries.id });
  return rows[0]?.id ?? null;
}

/** Cet envoi a-t-il déjà été réservé (quel que soit son résultat) ? */
export async function alreadyReserved(dedupKey: string, channel: Channel): Promise<boolean> {
  const rows = await db
    .select({ id: schema.deliveries.id })
    .from(schema.deliveries)
    .where(and(eq(schema.deliveries.dedupKey, dedupKey), eq(schema.deliveries.channel, channel)))
    .limit(1);
  return rows.length > 0;
}

/** Enregistre le résultat d'un envoi réservé. */
export async function finish(ids: number[], result: { ok: true } | { ok: false; error: string }) {
  if (!ids.length) return;
  await db
    .update(schema.deliveries)
    .set(result.ok ? { status: "sent", error: null } : { status: "failed", error: result.error.slice(0, 1000) })
    .where(inArray(schema.deliveries.id, ids));
}

/**
 * Échec de transport (WAHA injoignable) : le message n'est pas parti.
 * La ligne reste dans le journal (échec visible) mais sa clé est renommée,
 * ce qui libère la clé d'origine pour un nouvel essai à la prochaine exécution.
 */
export async function releaseForRetry(ids: number[], error: string, now: Date) {
  if (!ids.length) return;
  await db
    .update(schema.deliveries)
    .set({
      status: "failed",
      error: `${error.slice(0, 900)} (nouvel essai prévu)`,
      dedupKey: sql`left(${schema.deliveries.dedupKey}, 120) || ':retry:' || ${String(now.getTime())} || ':' || ${schema.deliveries.id}`,
    })
    .where(inArray(schema.deliveries.id, ids));
}

/** Messages WhatsApp déjà partis (ou tentés) vers ce numéro depuis `since`. */
export async function whatsappCountSince(recipient: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.deliveries)
    .where(
      and(
        eq(schema.deliveries.channel, "whatsapp"),
        eq(schema.deliveries.recipient, recipient),
        gte(schema.deliveries.createdAt, since),
        // les tentatives relâchées pour un nouvel essai ne comptent pas
        sql`${schema.deliveries.dedupKey} not like '%:retry:%'`,
      ),
    );
  return row?.n ?? 0;
}
