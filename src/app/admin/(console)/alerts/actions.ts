"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { str } from "@/lib/people/server";
import type { ActionResult } from "@/lib/people/types";

/** Un admin marque une alerte « résolue » à la main (journalisé). */
export async function resolveAlertAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const u = await requireStaff("admin");
  const id = z.coerce.number().int().positive().max(2_147_483_647).safeParse(str(form, "alertId"));
  if (!id.success) return { ok: false, error: "errInvalid" };

  const [a] = await db
    .select({
      id: schema.alerts.id,
      type: schema.alerts.type,
      status: schema.alerts.status,
      treeSchool: schema.trees.schoolId,
      studentSchool: schema.students.schoolId,
    })
    .from(schema.alerts)
    .leftJoin(schema.trees, eq(schema.trees.id, schema.alerts.treeId))
    .leftJoin(schema.students, eq(schema.students.id, schema.alerts.studentId))
    .where(eq(schema.alerts.id, id.data))
    .limit(1);
  const school = a?.treeSchool ?? a?.studentSchool;
  if (!a || (school != null && !canAccessSchool(u, school))) return { ok: false, error: "errNotFound" };
  if (a.status !== "open") return { ok: true, msg: "noChange" };

  await db
    .update(schema.alerts)
    .set({ status: "resolved", resolvedAt: new Date() })
    .where(and(eq(schema.alerts.id, a.id), eq(schema.alerts.status, "open")));
  await audit({ kind: "staff", id: u.id }, "resolve_manual", "alert", a.id, { type: a.type });
  refresh();
  return { ok: true, msg: "alertResolved" };
}
