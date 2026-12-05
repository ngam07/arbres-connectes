import Link from "next/link";
import { requireStaff, type StaffRole } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminShell } from "@/lib/i18n/dict/admin-shell";
import { common } from "@/lib/i18n/dict/common";
import { translator } from "@/lib/i18n/core";
import { LangSwitch } from "@/components/LangSwitch";
import { logoutAction } from "../login/actions";

/**
 * Coquille de la console. Toutes les pages sous admin/(console) sont protégées ici,
 * MAIS chaque page et action doit aussi appeler requireStaff() (défense en profondeur).
 */
const NAV: { href: string; key: Parameters<ReturnType<typeof translator<typeof adminShell.fr>>>[0]; min: StaffRole }[] = [
  { href: "/admin", key: "navDashboard", min: "team" },
  { href: "/admin/schools", key: "navSchools", min: "team" },
  { href: "/admin/species", key: "navSpecies", min: "admin" },
  { href: "/admin/trees", key: "navTrees", min: "team" },
  { href: "/admin/students", key: "navStudents", min: "team" },
  { href: "/admin/alerts", key: "navAlerts", min: "team" },
  { href: "/admin/scores", key: "navScores", min: "team" },
  { href: "/admin/deliveries", key: "navDeliveries", min: "admin" },
  { href: "/admin/exports", key: "navExports", min: "admin" },
  { href: "/admin/audit", key: "navAudit", min: "admin" },
  { href: "/admin/users", key: "navUsers", min: "super_admin" },
  { href: "/admin/settings", key: "navSettings", min: "admin" },
];
const RANK: Record<StaffRole, number> = { team: 1, admin: 2, super_admin: 3 };

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaff();
  const { t, lang } = await getT(adminShell);
  const c = translator(common, lang);
  const roleLabel = { super_admin: t("roleSuperAdmin"), admin: t("roleAdmin"), team: t("roleTeam") }[user.role];

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-black/5 bg-white md:w-60 md:shrink-0 md:border-b-0 md:border-e">
        <div className="flex items-center justify-between p-4 md:block">
          <Link href="/admin" className="block">
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">{t("console")}</p>
            <p className="text-lg font-semibold">{c("appName")}</p>
          </Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible">
          {NAV.filter((n) => RANK[user.role] >= RANK[n.min]).map((n) => (
            <Link key={n.href} href={n.href}
              className="whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-emerald-50 hover:text-emerald-800">
              {t(n.key)}
            </Link>
          ))}
        </nav>
        <div className="hidden border-t border-black/5 p-4 text-sm md:block">
          <p className="font-medium">{user.name}</p>
          <p className="text-gray-500">{roleLabel}</p>
          <div className="mt-3 flex items-center gap-2">
            <LangSwitch lang={lang} label={c("switchLang")} />
            <form action={logoutAction}>
              <button className="text-sm text-gray-600 hover:text-red-600">{c("logout")}</button>
            </form>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
