"use client";

import { useActionState } from "react";
import { studentLoginAction, type StudentLoginState } from "@/app/app/login/actions";
import { translator, type Lang } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";

const ERR = { invalid: "errInvalid", locked: "errLocked", rate_limited: "errRateLimited" } as const;

/** Formulaire de connexion : gros champs, clavier numérique. */
export function LoginForm({ lang, next }: { lang: Lang; next: string }) {
  const t = translator(app, lang);
  const [state, action, pending] = useActionState<StudentLoginState, FormData>(studentLoginAction, null);
  const field =
    "w-full rounded-2xl border-2 border-gray-300 bg-white px-4 py-4 text-2xl tracking-wider focus:border-emerald-600 focus:outline-none";
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className="mb-2 block text-lg font-medium">{t("whatsapp")}</span>
        <input name="whatsapp" type="tel" inputMode="numeric" autoComplete="tel" required dir="ltr"
          maxLength={20} className={field} />
      </label>
      <label className="block">
        <span className="mb-2 block text-lg font-medium">{t("code")}</span>
        <input name="code" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}"
          maxLength={6} minLength={6} required dir="ltr" className={`${field} text-center tracking-[0.5em]`} />
      </label>
      {state?.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-lg font-medium text-red-700">{t(ERR[state.error])}</p>
      )}
      <button disabled={pending}
        className="w-full rounded-2xl bg-emerald-600 py-4 text-2xl font-semibold text-white active:bg-emerald-700 disabled:opacity-60">
        {t("loginSubmit")}
      </button>
    </form>
  );
}
