import "server-only";
import { cookies } from "next/headers";
import { and, eq, gt, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import { randomToken, sha256 } from "@/lib/utils";

export type SessionKind = "staff" | "student";

export const COOKIE: Record<SessionKind, string> = {
  staff: "ac_staff",
  student: "ac_student",
};

const TTL_MS: Record<SessionKind, number> = {
  staff: 12 * 3600_000, // 12 h
  student: 90 * 24 * 3600_000, // 90 jours : les collégiens ne se reconnectent pas sans cesse
};

const secure = process.env.NODE_ENV === "production";

/** Crée une session en base ; le cookie ne contient qu'un jeton aléatoire. */
export async function createSession(kind: SessionKind, subjectId: number) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + TTL_MS[kind]);
  await db.insert(schema.sessions).values({ tokenHash: sha256(token), kind, subjectId, expiresAt });
  const store = await cookies();
  store.set(COOKIE[kind], token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/** Lit la session courante (null si absente ou expirée). */
export async function readSession(kind: SessionKind): Promise<{ subjectId: number } | null> {
  const store = await cookies();
  const token = store.get(COOKIE[kind])?.value;
  if (!token) return null;
  const [row] = await db
    .select({ subjectId: schema.sessions.subjectId })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.tokenHash, sha256(token)),
        eq(schema.sessions.kind, kind),
        gt(schema.sessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function destroySession(kind: SessionKind) {
  const store = await cookies();
  const token = store.get(COOKIE[kind])?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
  store.delete(COOKIE[kind]);
}

/** Révoque toutes les sessions d'un compte (code réinitialisé, compte désactivé). */
export async function revokeAllSessions(kind: SessionKind, subjectId: number) {
  await db
    .delete(schema.sessions)
    .where(and(eq(schema.sessions.kind, kind), eq(schema.sessions.subjectId, subjectId)));
}

export async function purgeExpiredSessions() {
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
}
