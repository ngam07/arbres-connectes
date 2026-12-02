"use server";

import { cookies } from "next/headers";
import { LANG_COOKIE } from "./server";

/** Change la langue (cookie d'un an). */
export async function setLang(lang: "fr" | "ar") {
  if (lang !== "fr" && lang !== "ar") return;
  (await cookies()).set(LANG_COOKIE, lang, {
    path: "/",
    maxAge: 365 * 24 * 3600,
    sameSite: "lax",
  });
}
