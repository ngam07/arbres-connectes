"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { loginStaff } from "@/lib/auth/login";
import { destroySession } from "@/lib/auth/session";

export type LoginState = { error: "invalid" | "locked" | "rate_limited" } | null;

const Schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = Schema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "invalid" };
  const r = await loginStaff(parsed.data.email, parsed.data.password);
  if (!r.ok) return { error: r.error };
  redirect("/admin");
}

export async function logoutAction() {
  await destroySession("staff");
  redirect("/admin/login");
}
