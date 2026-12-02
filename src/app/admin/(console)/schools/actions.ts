"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { checkSchoolPosition, MAX_SCHOOL_DISTANCE_KM } from "@/lib/admin-core/geo";
import { formNumber } from "@/lib/admin-core/scope";
import { echo, zodFields, type CoreFormState } from "@/lib/admin-core/form-state";
import { pick } from "@/lib/i18n/core";
import { getLang } from "@/lib/i18n/server";

const SchoolSchema = z.object({
  nameFr: z.string().trim().min(2).max(160),
  nameAr: z.string().trim().min(2).max(160),
  cityId: z.number().int().positive(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  active: z.boolean(),
});

/** Lit, valide et contrôle la cohérence GPS. Retourne les données ou un état d'erreur. */
async function parseSchool(form: FormData): Promise<{ data: z.infer<typeof SchoolSchema> } | { state: CoreFormState }> {
  const parsed = SchoolSchema.safeParse({
    nameFr: form.get("nameFr"),
    nameAr: form.get("nameAr"),
    cityId: formNumber(form, "cityId"),
    lat: formNumber(form, "lat"),
    lng: formNumber(form, "lng"),
    active: form.get("active") === "on",
  });
  if (!parsed.success) {
    return {
      state: {
        error: "errInvalid",
        fields: zodFields(parsed.error.issues, {
          nameFr: "errName",
          nameAr: "errName",
          cityId: "errCity",
          lat: "errLatRange",
          lng: "errLngRange",
        }),
      },
    };
  }
  const d = parsed.data;
  const [city] = await db.select().from(schema.cities).where(eq(schema.cities.id, d.cityId)).limit(1);
  if (!city) return { state: { error: "errInvalid", fields: { cityId: "errCity" } } };
  const check = checkSchoolPosition(d, city);
  if (!check.ok) {
    if (check.error === "too_far") {
      const lang = await getLang();
      return {
        state: {
          error: "errTooFar",
          vars: { km: check.km, city: pick(lang, city.nameFr, city.nameAr), max: MAX_SCHOOL_DISTANCE_KM },
        },
      };
    }
    return { state: { error: "errInvalid", fields: check.error === "lat_range" ? { lat: "errLatRange" } : { lng: "errLngRange" } } };
  }
  return { data: d };
}

export async function createSchoolAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("admin");
  const r = await parseSchool(form);
  if ("state" in r) return { ...r.state, values: echo(form) };
  const [row] = await db.insert(schema.schools).values(r.data).returning({ id: schema.schools.id });
  await audit({ kind: "staff", id: user.id }, "create", "school", row.id, r.data);
  revalidatePath("/admin/schools");
  redirect("/admin/schools");
}

export async function updateSchoolAction(_prev: CoreFormState, form: FormData): Promise<CoreFormState> {
  const user = await requireStaff("admin");
  const id = formNumber(form, "id");
  if (!Number.isInteger(id) || id <= 0) return { error: "errNotFound" };
  const r = await parseSchool(form);
  if ("state" in r) return { ...r.state, values: echo(form) };
  const [before] = await db.select().from(schema.schools).where(eq(schema.schools.id, id)).limit(1);
  if (!before) return { error: "errNotFound" };
  await db.update(schema.schools).set(r.data).where(eq(schema.schools.id, id));
  await audit({ kind: "staff", id: user.id }, "update", "school", id, {
    before: { nameFr: before.nameFr, nameAr: before.nameAr, cityId: before.cityId, lat: before.lat, lng: before.lng, active: before.active },
    after: r.data,
  });
  revalidatePath("/admin/schools");
  redirect("/admin/schools");
}
