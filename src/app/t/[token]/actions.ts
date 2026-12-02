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
      // En ligne : toujours l'heure du serveur (audit F-06) — l'heure du téléphone est ignorée.
      photo: photo instanceof File ? photo : null,
    });
  } catch (e) {
    console.error("waterAction", e);
    return { ok: false, error: "error" };
  }
}
