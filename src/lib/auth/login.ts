import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { burnTime, verifySecret } from "./password";
import { createSession } from "./session";
import { clientIp, rateLimit } from "./rate-limit";
import { audit } from "@/lib/audit";
import { normalizeWhatsapp } from "@/lib/utils";

/** Après 5 échecs, le compte est bloqué 15 minutes. */
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

export type LoginResult = { ok: true } | { ok: false; error: "invalid" | "locked" | "rate_limited" };

export async function loginStaff(email: string, password: string): Promise<LoginResult> {
  const ip = await clientIp();
  if (!(await rateLimit(`login:staff:${ip}`, 20, 15 * 60))) return { ok: false, error: "rate_limited" };

  const [user] = await db
    .select()
    .from(schema.staffUsers)
    .where(sql`lower(${schema.staffUsers.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);

  if (!user || !user.active) {
    await burnTime(password);
    return { ok: false, error: "invalid" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) return { ok: false, error: "locked" };

  if (!(await verifySecret(password, user.passwordHash))) {
    const fails = user.failedAttempts + 1;
    await db
      .update(schema.staffUsers)
      .set({
        failedAttempts: fails >= MAX_FAILS ? 0 : fails,
        lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MS) : null,
      })
      .where(eq(schema.staffUsers.id, user.id));
    await audit(null, fails >= MAX_FAILS ? "login_locked" : "login_failed", "staff", user.id);
    return { ok: false, error: fails >= MAX_FAILS ? "locked" : "invalid" };
  }

  await db
    .update(schema.staffUsers)
    .set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.staffUsers.id, user.id));
  await createSession("staff", user.id);
  await audit({ kind: "staff", id: user.id }, "login", "staff", user.id);
  return { ok: true };
}

export async function loginStudent(whatsappInput: string, code: string): Promise<LoginResult> {
  const ip = await clientIp();
  if (!(await rateLimit(`login:student:${ip}`, 30, 15 * 60))) return { ok: false, error: "rate_limited" };

  const whatsapp = normalizeWhatsapp(whatsappInput);
  const [st] = whatsapp
    ? await db.select().from(schema.students).where(eq(schema.students.whatsapp, whatsapp)).limit(1)
    : [];

  if (!st || !st.active) {
    await burnTime(code);
    return { ok: false, error: "invalid" };
  }
  if (st.lockedUntil && st.lockedUntil > new Date()) return { ok: false, error: "locked" };

  if (!(await verifySecret(code.trim(), st.codeHash))) {
    const fails = st.failedAttempts + 1;
    await db
      .update(schema.students)
      .set({
        failedAttempts: fails >= MAX_FAILS ? 0 : fails,
        lockedUntil: fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MS) : null,
      })
      .where(eq(schema.students.id, st.id));
    return { ok: false, error: fails >= MAX_FAILS ? "locked" : "invalid" };
  }

  await db
    .update(schema.students)
    .set({ failedAttempts: 0, lockedUntil: null, lastSeenAt: new Date() })
    .where(eq(schema.students.id, st.id));
  await createSession("student", st.id);
  await audit({ kind: "student", id: st.id }, "login", "student", st.id);
  return { ok: true };
}
