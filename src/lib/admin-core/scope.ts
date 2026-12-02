import "server-only";
import { inArray } from "drizzle-orm";
import { schema } from "@/db";
import type { StaffUser } from "@/lib/auth/dal";

/**
 * Filtre SQL sur les arbres selon le périmètre de l'utilisateur
 * (undefined = tous les collèges ; liste vide = aucun arbre).
 */
export function treeScope(u: StaffUser) {
  if (u.schoolIds === null) return undefined;
  return inArray(schema.trees.schoolId, u.schoolIds.length ? u.schoolIds : [-1]);
}

/** Lit un entier positif dans un paramètre d'URL (sinon null). */
export function intParam(v: string | string[] | undefined): number | null {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s || !/^\d{1,9}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

/** Lit un nombre décimal d'un champ de formulaire (accepte la virgule). */
export function formNumber(form: FormData, key: string): number {
  const v = form.get(key);
  if (typeof v !== "string" || v.trim() === "") return Number.NaN;
  return Number(v.trim().replace(",", "."));
}
