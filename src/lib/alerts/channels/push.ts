import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SendResult } from "./whatsapp";

/** Contenu d'une notification push (lu par le service worker de la PWA). */
export type PushPayload = { title: string; body: string; url: string };

let vapidReady: boolean | null = null;

/** Configure VAPID une seule fois ; false si les clés manquent. */
function ensureVapid(): boolean {
  if (vapidReady !== null) return vapidReady;
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.org";
  if (!pub || !priv) return (vapidReady = false);
  try {
    setVapidDetails(subject, pub, priv);
    vapidReady = true;
  } catch {
    vapidReady = false;
  }
  return vapidReady;
}

/** Identifiants des collégiens qui ont au moins un abonnement push. */
export async function studentsWithPush(studentIds: number[]): Promise<Set<number>> {
  if (!studentIds.length) return new Set();
  const rows = await db
    .selectDistinct({ id: schema.pushSubscriptions.studentId })
    .from(schema.pushSubscriptions)
    .where(inArray(schema.pushSubscriptions.studentId, studentIds));
  return new Set(rows.map((r) => r.id));
}

/**
 * Envoie une notification à TOUS les appareils d'un collégien.
 * Succès si au moins un appareil l'a reçue. Les abonnements expirés (404/410)
 * sont supprimés. Ne lève jamais d'exception.
 */
export async function sendPushToStudent(studentId: number, payload: PushPayload): Promise<SendResult> {
  if (!ensureVapid()) return { ok: false, error: "not_configured" };
  try {
    const subs = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.studentId, studentId));
    if (!subs.length) return { ok: false, error: "no_subscription" };

    const body = JSON.stringify(payload);
    const errors: string[] = [];
    let delivered = 0;
    for (const s of subs) {
      try {
        await sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 24 * 3600, timeout: 15_000 },
        );
        delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Abonnement révoqué (application supprimée, navigateur réinitialisé…)
          await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
          errors.push(`gone_${status}`);
        } else {
          errors.push(status ? `http_${status}` : String((e as Error).message ?? e).slice(0, 80));
        }
      }
    }
    return delivered > 0 ? { ok: true } : { ok: false, error: errors.join(",").slice(0, 300) || "failed" };
  } catch (e) {
    return { ok: false, error: `push:${String((e as Error).message ?? e).slice(0, 120)}` };
  }
}
