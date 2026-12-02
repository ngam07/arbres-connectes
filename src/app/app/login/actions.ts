"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { loginStudent } from "@/lib/auth/login";
import { destroySession } from "@/lib/auth/session";
import { safeNext } from "@/lib/safe-next";

export type StudentLoginState = { error: "invalid" | "locked" | "rate_limited" } | null;

const Schema = z.object({
  whatsapp: z.string().trim().min(8).max(25),
  code: z.string().trim().regex(/^\d{6}$/),
});

/** Connexion collégien : numéro WhatsApp + code à 6 chiffres. */
export async function studentLoginAction(_prev: StudentLoginState, form: FormData): Promise<StudentLoginState> {
  const parsed = Schema.safeParse({ whatsapp: form.get("whatsapp"), code: form.get("code") });
  if (!parsed.success) return { error: "invalid" };
  const r = await loginStudent(parsed.data.whatsapp, parsed.data.code);
  if (!r.ok) return { error: r.error };
  redirect(safeNext(form.get("next")));
}

export async function studentLogoutAction() {
  await destroySession("student");
  redirect("/app/login");
}
