import Link from "next/link";
import type { Student } from "@/lib/auth/dal";
import { translator, type Lang } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";
import { LangSwitch } from "@/components/LangSwitch";
import { LeafMark } from "./LeafMark";
import { LogoutButton } from "./LogoutButton";
import { PwaRuntime } from "./PwaRuntime";

/**
 * Coquille de l'application des parrains : en-tête, file hors-ligne, barre du bas.
 * Utilisée par /app/(espace) et par /t/[token] (cible des QR codes).
 */
export function AppShell({ student, lang, children }: { student: Student; lang: Lang; children: React.ReactNode }) {
  const t = translator(app, lang);
  const c = translator(common, lang);
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-background">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-black/5 bg-white/95 px-4 py-2 backdrop-blur">
        <Link href="/app" className="flex min-w-0 items-center gap-2">
          <LeafMark className="h-8 w-8" />
          <span className="text-base leading-tight font-semibold text-emerald-800">{c("appName")}</span>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <LangSwitch lang={lang} label={c("switchLang")} className="whitespace-nowrap px-3 py-1.5 text-sm" />
          <LogoutButton label={c("logout")} />
        </div>
      </header>
      <PwaRuntime lang={lang} studentId={student.id} />
      <main className="flex-1 px-4 pt-4 pb-28">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-md gap-2 border-t border-black/5 bg-white p-2">
        <Link href="/app" className="flex-1 rounded-xl py-3 text-center text-lg font-semibold text-emerald-800 active:bg-emerald-50">
          {t("navHome")}
        </Link>
        <Link href="/app/scan" className="flex-1 rounded-xl bg-emerald-600 py-3 text-center text-lg font-semibold text-white active:bg-emerald-700">
          {t("navScan")}
        </Link>
      </nav>
    </div>
  );
}
