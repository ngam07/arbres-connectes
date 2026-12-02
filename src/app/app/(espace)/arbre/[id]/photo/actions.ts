"use server";

import { requireStudent } from "@/lib/auth/dal";
import { recordMonthlyPhoto, type MonthlyPhotoResult } from "@/lib/monthly-photo-service";

/** Photo mensuelle + hauteur (photo obligatoire, une par arbre et par mois). */
export async function monthlyPhotoAction(form: FormData): Promise<MonthlyPhotoResult> {
  const student = await requireStudent();
  const photo = form.get("photo");
  try {
    return await recordMonthlyPhoto(student, {
      treeId: form.get("treeId"),
      heightCm: form.get("heightCm"),
      photo: photo instanceof File ? photo : null,
    });
  } catch (e) {
    console.error("monthlyPhotoAction", e);
    return { ok: false, error: "error" };
  }
}
