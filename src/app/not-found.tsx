import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { common } from "@/lib/i18n/dict/common";

/** Page « introuvable » dans la langue courante (REC-08). */
export default async function NotFound() {
  const { t } = await getT(common);
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="text-6xl font-bold text-emerald-700">404</p>
      <h1 className="text-xl font-semibold">{t("notFound")}</h1>
      <Link href="/" className="rounded-full bg-emerald-600 px-5 py-2 font-medium text-white hover:bg-emerald-700">
        {t("appName")}
      </Link>
    </main>
  );
}
