import type { Metadata } from "next";
import Link from "next/link";
import "./public.css";
import { LangSwitch } from "@/components/LangSwitch";
import { NavLinks } from "@/components/public/NavLinks";
import { IconSapling } from "@/components/public/Icons";
import { getPublicT } from "@/components/public/i18n";
import { common } from "@/lib/i18n/dict/common";

/** Adresse publique du site : sert aux liens Open Graph (images des fiches arbres). */
export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
};

/** Cadre du site public : en-tête léger, navigation, pied de page avec les mentions. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const { t, c, lang } = await getPublicT();
  // Le nom du projet dans l'autre langue, en second
  const otherName = lang === "ar" ? common.fr.appName : common.ar.appName;
  const nav = [
    { href: "/", label: t("navHome") },
    { href: "/carte", label: t("navMap") },
    { href: "/colleges", label: t("navSchools"), also: ["/arbres"] }, // une fiche arbre appartient à un collège
  ];

  return (
    <div className="pub flex min-h-screen flex-col">
      <a href="#contenu"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-[2000] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow">
        {t("skipToContent")}
      </a>

      <header className="sticky top-0 z-[1100] border-b border-(--line) bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-(--leaf-soft) text-(--leaf-deep)">
              <IconSapling className="size-5" />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-semibold">{c("appName")}</span>
              <span className="block truncate text-xs text-(--muted)" lang={lang === "ar" ? "fr" : "ar"}>
                {otherName}
              </span>
            </span>
          </Link>
          <div className="ms-auto hidden md:block">
            <NavLinks items={nav} label={t("navLabel")} />
          </div>
          <LangSwitch lang={lang} label={c("switchLang")} className="ms-auto shrink-0 bg-white md:ms-2" />
        </div>
        {/* Sur mobile, la navigation passe sur une seconde ligne */}
        <div className="border-t border-(--line) px-3 py-1.5 md:hidden">
          <NavLinks items={nav} label={t("navLabel")} />
        </div>
      </header>

      <main id="contenu" className="flex-1">{children}</main>

      <footer className="mt-20 border-t border-(--line) bg-white">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 text-sm sm:px-8 md:grid-cols-[1fr_auto] md:items-end">
          <div className="space-y-2">
            <p className="font-semibold">{c("appName")}</p>
            <p className="max-w-xl text-(--muted)">{t("footerLive")}</p>
          </div>
          <div className="space-y-1 text-(--muted) md:text-end">
            <p>{t("footerCarried")}</p>
            <p>{t("footerTech")}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
