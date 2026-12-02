import { requireStudent } from "@/lib/auth/dal";
import { getLang } from "@/lib/i18n/server";
import { AppShell } from "@/components/app/AppShell";

/**
 * Espace connecté du collégien. Protégé ici, MAIS chaque page et action
 * appelle aussi requireStudent() (défense en profondeur).
 */
export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const student = await requireStudent();
  const lang = await getLang();
  return (
    <AppShell student={student} lang={lang}>
      {children}
    </AppShell>
  );
}
