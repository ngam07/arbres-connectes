import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_LANG, translator, type Dict, type Lang } from "./core";

export const LANG_COOKIE = "lang";

/** Langue courante : cookie « lang », sinon français. */
export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return v === "ar" || v === "fr" ? v : DEFAULT_LANG;
}

/** Traducteur pour un dictionnaire donné, dans la langue courante. */
export async function getT<F extends Record<string, string>>(dict: Dict<F>) {
  const lang = await getLang();
  return { t: translator(dict, lang), lang };
}
