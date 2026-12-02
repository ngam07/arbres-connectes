import { redirect } from "next/navigation";
import { getStudent } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";
import { safeNext } from "@/lib/safe-next";
import { LangSwitch } from "@/components/LangSwitch";
import { LeafMark } from "@/components/app/LeafMark";
import { LoginForm } from "@/components/app/LoginForm";

export const metadata = { title: "Connexion" };

/** Connexion du collégien (seule page de /app accessible sans session). */
export default async function StudentLogin({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const sp = await searchParams;
  const next = safeNext(Array.isArray(sp.next) ? sp.next[0] : sp.next);
  if (await getStudent()) redirect(next);
  const { t, lang } = await getT(app);
  const c = translator(common, lang);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-5 py-6">
      <div className="flex justify-end">
        <LangSwitch lang={lang} label={c("switchLang")} className="px-4 py-2 text-base" />
      </div>
      <div className="mt-6 mb-8 flex flex-col items-center text-center">
        <LeafMark className="h-20 w-20" />
        <p className="mt-3 text-xl font-semibold text-emerald-800">{c("appName")}</p>
        <h1 className="mt-1 text-3xl font-bold">{t("loginTitle")}</h1>
        <p className="mt-2 text-lg text-gray-600">{t("loginIntro")}</p>
      </div>
      <LoginForm lang={lang} next={next} />
      <p className="mt-6 text-center text-base text-gray-500">{t("lostCode")}</p>
    </main>
  );
}
