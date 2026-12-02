import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/auth/dal";
import { getTreeState } from "@/lib/trees";
import { isActiveSponsor, treesWithPhotoForMonth } from "@/lib/student-trees";
import { currentMonthKey } from "@/lib/monthly-photo-service";
import { getT } from "@/lib/i18n/server";
import { pick } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { MonthlyPhotoForm } from "@/components/app/MonthlyPhotoForm";

export const metadata = { title: "Photo du mois" };

/** Photo du mois d'un arbre (scan non exigé, parrain actif uniquement). */
export default async function MonthlyPhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const student = await requireStudent();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  if (!(await isActiveSponsor(student.id, id))) notFound();
  const tree = await getTreeState(id);
  if (!tree) notFound();
  const { t, lang } = await getT(app);
  const already = (await treesWithPhotoForMonth([id], await currentMonthKey())).has(id);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t("monthlyTitle")}</h1>
        <p className="text-base text-gray-600">
          {pick(lang, tree.speciesFr, tree.speciesAr)} · {t("treeLabel", { code: tree.code })}
        </p>
      </div>
      {tree.status !== "alive" ? (
        <p className="rounded-2xl bg-gray-100 p-4 text-lg">{t("deadTree")}</p>
      ) : already ? (
        <p role="alert" className="rounded-2xl bg-emerald-50 p-4 text-lg font-medium text-emerald-800">{t("errAlready")}</p>
      ) : (
        <>
          <p className="text-lg">{t("monthlyHelp")}</p>
          <MonthlyPhotoForm lang={lang} treeId={id} />
        </>
      )}
    </div>
  );
}
