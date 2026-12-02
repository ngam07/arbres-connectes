import { redirect } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import { adminShell } from "@/lib/i18n/dict/admin-shell";
import { common } from "@/lib/i18n/dict/common";
import { translator } from "@/lib/i18n/core";
import { getStaff } from "@/lib/auth/dal";
import { LangSwitch } from "@/components/LangSwitch";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Console" };

export default async function AdminLogin() {
  if (await getStaff()) redirect("/admin");
  const { t, lang } = await getT(adminShell);
  const c = translator(common, lang);
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-black/5">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-emerald-700">{c("appName")}</p>
            <h1 className="text-xl font-semibold">{t("loginTitle")}</h1>
          </div>
          <LangSwitch lang={lang} label={c("switchLang")} />
        </div>
        <LoginForm
          labels={{
            email: t("email"),
            password: t("password"),
            submit: c("login"),
            invalid: t("errInvalid"),
            locked: t("errLocked"),
            rate_limited: t("errRateLimited"),
          }}
        />
      </div>
    </main>
  );
}
