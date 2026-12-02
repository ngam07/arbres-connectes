import type { AdminCoreKey } from "@/lib/i18n/dict/admin-core";

/**
 * Résultat d'une action serveur de la console (formulaires useActionState).
 * Les messages sont des CLÉS du dictionnaire admin-core : la traduction se fait à l'affichage.
 */
export type CoreFormState = {
  error?: AdminCoreKey;
  vars?: Record<string, string | number>;
  fields?: Partial<Record<string, AdminCoreKey>>;
  /** Valeurs saisies, renvoyées en cas d'erreur (React vide le formulaire après l'action) */
  values?: Record<string, string>;
  success?: AdminCoreKey;
  successVars?: Record<string, string | number>;
} | null;

/** Convertit les erreurs zod en erreurs par champ (clé générique errInvalid sauf précision). */
export function zodFields(
  issues: { path: PropertyKey[] }[],
  specific: Partial<Record<string, AdminCoreKey>> = {},
): Partial<Record<string, AdminCoreKey>> {
  const out: Partial<Record<string, AdminCoreKey>> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "");
    if (k && !out[k]) out[k] = specific[k] ?? "errInvalid";
  }
  return out;
}

/** Copie les champs texte d'un formulaire (les fichiers sont ignorés). */
export function echo(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  return out;
}
