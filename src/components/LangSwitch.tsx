"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setLang } from "@/lib/i18n/actions";
import type { Lang } from "@/lib/i18n/core";

/** Bouton qui bascule entre français et arabe. */
export function LangSwitch({ lang, label, className = "" }: { lang: Lang; label: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await setLang(lang === "fr" ? "ar" : "fr");
          router.refresh();
        })
      }
      className={`rounded-full border border-emerald-700/20 px-3 py-1 text-sm font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 ${className}`}
    >
      {label}
    </button>
  );
}
