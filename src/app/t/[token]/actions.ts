"use server";

import { requireStudent } from "@/lib/auth/dal";
import { waterAsCurrentStudent, type WaterResult } from "@/lib/watering-service";

/** « J'ai arrosé » — toute la vérification est faite par watering-service. */
export async function waterAction(form: FormData): Promise<WaterResult> {
  await requireStudent();
  const photo = form.get("photo");
  try {
    return await waterAsCurrentStudent({
      token: form.get("token"),
      liters: form.get("liters"),
      clientUuid: form.get("clientUuid"),
      clientTime: form.get("clientTime"),
      photo: photo instanceof File ? photo : null,
    });
  } catch (e) {
    console.error("waterAction", e);
    return { ok: false, error: "error" };
  }
}
