"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { formNumber } from "@/lib/admin-core/scope";
import { echo, zodFields, type CoreFormState } from "@/lib/admin-core/form-state";

const SpeciesSchema = z.object({
  nameFr: z.string().trim().min(2).max(120),
  nameAr: z.string().trim().min(2).max(120),
  waterLiters: z.number().positive().max(1000),
  intervalDaysHot: z.number().min(0.25).max(60),
  intervalDaysCool: z.number().min(0.25).max(60),
  co2KgPerYear: z.number().min(0).max(10000),
  active: z.boolean(),
});

function parse(form: FormData) {
  return SpeciesSchema.safeParse({
    nameFr: form.get("nameFr"),
    nameAr: form.get("nameAr"),
    waterLiters: formNumber(form, "waterLiters"),
    intervalDaysHot: formNumber(form, "intervalDaysHot"),
    intervalDaysCool: formNumber(form, "intervalDaysCool"),
    co2KgPerYear: formNumber(form, "co2KgPerYear"),
    active: form.get("active") === "on",
  });
}

const NAME_ERRORS = { nameFr: "errName", nameAr: "errName" } as const;

export async function createSpeciesAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("admin");
  const p = parse(form);
  if (!p.success) return { error: "errInvalid", fields: zodFields(p.error.issues, NAME_ERRORS), values: echo(form) };
  const [row] = await db.insert(schema.species).values(p.data).returning({ id: schema.species.id });
  await audit({ kind: "staff", id: user.id }, "create", "species", row.id, p.data);
  revalidatePath("/admin/species");
  redirect("/admin/species");
}

export async function updateSpeciesAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("admin");
  const id = formNumber(form, "id");
  if (!Number.isInteger(id) || id <= 0) return { error: "errNotFound" };
  const p = parse(form);
  if (!p.success) return { error: "errInvalid", fields: zodFields(p.error.issues, NAME_ERRORS), values: echo(form) };
  const [before] = await db.select().from(schema.species).where(eq(schema.species.id, id)).limit(1);
  if (!before) return { error: "errNotFound" };
  // Les arbres existants gardent leurs propres valeurs : seule la fiche espèce change.
  await db.update(schema.species).set(p.data).where(eq(schema.species.id, id));
  const prev = {
    nameFr: before.nameFr, nameAr: before.nameAr, waterLiters: before.waterLiters,
    intervalDaysHot: before.intervalDaysHot, intervalDaysCool: before.intervalDaysCool,
    co2KgPerYear: before.co2KgPerYear, active: before.active,
  };
  await audit({ kind: "staff", id: user.id }, "update", "species", id, { before: prev, after: p.data });
  revalidatePath("/admin/species");
  redirect("/admin/species");
}
