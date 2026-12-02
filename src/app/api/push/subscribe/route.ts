import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { getStudent } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";

/**
 * Abonnement aux notifications push du collégien connecté.
 * POST : enregistre (ou rattache) l'abonnement ; DELETE : le supprime.
 * L'envoi des notifications est fait par le moteur d'alertes.
 */

const SubSchema = z.object({
  endpoint: z.url().max(1000).startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});
const DelSchema = z.object({ endpoint: z.string().max(1000) });

const json = (body: unknown, status = 200) => Response.json(body, { status });

function crossSite(req: Request) {
  return req.headers.get("sec-fetch-site") === "cross-site";
}

export async function POST(req: Request) {
  if (crossSite(req)) return json({ error: "forbidden" }, 403);
  const student = await getStudent();
  if (!student) return json({ error: "unauthorized" }, 401);
  const parsed = SubSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid" }, 400);
  const { endpoint, keys } = parsed.data;
  const [row] = await db
    .insert(schema.pushSubscriptions)
    .values({ studentId: student.id, endpoint, p256dh: keys.p256dh, auth: keys.auth })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { studentId: student.id, p256dh: keys.p256dh, auth: keys.auth },
    })
    .returning({ id: schema.pushSubscriptions.id });
  await audit({ kind: "student", id: student.id }, "push_subscribe", "push_subscription", row.id);
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  if (crossSite(req)) return json({ error: "forbidden" }, 403);
  const student = await getStudent();
  if (!student) return json({ error: "unauthorized" }, 401);
  const parsed = DelSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "invalid" }, 400);
  const rows = await db
    .delete(schema.pushSubscriptions)
    .where(
      and(
        eq(schema.pushSubscriptions.endpoint, parsed.data.endpoint),
        eq(schema.pushSubscriptions.studentId, student.id),
      ),
    )
    .returning({ id: schema.pushSubscriptions.id });
  if (rows[0]) await audit({ kind: "student", id: student.id }, "push_unsubscribe", "push_subscription", rows[0].id);
  return json({ ok: true });
}
