import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getStudent } from "@/lib/auth/dal";
import { getTreeState } from "@/lib/trees";
import { getSettings } from "@/lib/settings";
import { getT } from "@/lib/i18n/server";
import { pick, translator } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";
import { isActiveSponsor, lastWaterings, schoolNames, treeIdByToken } from "@/lib/student-trees";
import { treeCode } from "@/lib/utils";
import { AppShell } from "@/components/app/AppShell";
import { HEALTH_BG, HEALTH_KEY } from "@/components/app/format";
import { WaterForm, type Blocked } from "@/components/app/WaterForm";

export const metadata = { title: "Arroser" };

/**
 * Cible des QR codes (scanner intégré ou appareil photo du téléphone).
 * Le jeton secret prouve que le parrain est devant l'arbre : c'est le seul accès à l'arrosage.
 */
export default async function QrTarget({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const treeId = await treeIdByToken(token);
  if (!treeId) notFound(); // réponse neutre : ne dit rien sur le jeton

  const student = await getStudent();
  if (!student) redirect(`/app/login?next=${encodeURIComponent(`/t/${token}`)}`);

  const { t, lang } = await getT(app);
  const c = translator(common, lang);

  if (!(await isActiveSponsor(student.id, treeId))) {
    return (
      <AppShell student={student} lang={lang}>
        <div data-testid="not-yours" className="space-y-4 text-center">
          <h1 className="text-2xl font-bold">{t("notYourTree")}</h1>
          <p className="text-lg text-gray-600">{t("notYourTreeHelp")}</p>
          <Link href={`/arbres/${treeCode(treeId)}`} className="block rounded-2xl border-2 border-emerald-600 py-4 text-lg font-semibold text-emerald-700">
            {t("seePublicPage")}
          </Link>
          <Link href="/app" className="block rounded-2xl bg-emerald-600 py-4 text-lg font-semibold text-white">{t("backHome")}</Link>
        </div>
      </AppShell>
    );
  }

  // canWater() calculé À CHAQUE SCAN (getTreeState), puis re-vérifié à l'envoi.
  const tree = await getTreeState(treeId);
  if (!tree) notFound();
  const s = await getSettings();
  const [last, schools] = await Promise.all([lastWaterings([treeId]), schoolNames([tree.schoolId])]);
  const lw = last.get(treeId);
  const school = schools.get(tree.schoolId);
  const blocked: Blocked | null =
    tree.status === "alive" && !tree.canWaterNow && tree.nextAllowedAt
      ? { nextAllowedAt: tree.nextAllowedAt.toISOString(), last: lw ? { at: lw.at.toISOString(), by: lw.by } : null }
      : null;

  return (
    <AppShell student={student} lang={lang}>
      <div className="space-y-4">
        <section className="flex overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          <span className={`w-3 shrink-0 ${HEALTH_BG[tree.health]}`} aria-hidden="true" />
          <div className="flex-1 p-4">
            <p className="text-sm font-medium text-emerald-700">{t("waterTitle")}</p>
            <div className="flex items-start justify-between gap-2">
              <h1 className="text-2xl font-bold">{pick(lang, tree.speciesFr, tree.speciesAr)}</h1>
              <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-white ${HEALTH_BG[tree.health]}`}>
                {c(HEALTH_KEY[tree.health])}
              </span>
            </div>
            <p className="text-sm text-gray-500">
              {t("treeLabel", { code: tree.code })}
              {school ? ` · ${pick(lang, school.nameFr, school.nameAr)}` : ""}
            </p>
          </div>
        </section>
        <WaterForm
          lang={lang}
          tz={s.timezone}
          nowIso={new Date().toISOString()}
          token={token}
          studentId={student.id}
          defaultLiters={tree.waterLiters}
          blocked={blocked}
          dead={tree.status !== "alive"}
        />
        <Link href={`/app/arbre/${treeId}`} className="block py-2 text-center text-lg font-medium text-emerald-700 underline">
          {t("seeTree")}
        </Link>
      </div>
    </AppShell>
  );
}
