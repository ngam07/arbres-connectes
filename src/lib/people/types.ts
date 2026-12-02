import type { PeopleKey } from "@/lib/i18n/dict/admin-people";
import type { FieldError } from "./settings-form";

/**
 * Résultat d'une action serveur de la console « parrains ».
 * Les messages sont des clés du dictionnaire admin-people (traduites côté client).
 * `code` n'est renvoyé qu'une fois, juste après création / réinitialisation : il n'est jamais relu.
 */
export type ActionResult =
  | {
      ok: true;
      msg?: PeopleKey;
      vars?: Record<string, string | number>;
      code?: string;
      waOk?: boolean;
      waError?: string;
      id?: number;
    }
  | { ok: false; error: PeopleKey; vars?: Record<string, string | number>; fields?: Record<string, FieldError> }
  | null;

export type PeopleAction = (prev: ActionResult, form: FormData) => Promise<ActionResult>;
