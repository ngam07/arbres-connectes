import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/auth/dal";
import { getTreeState } from "@/lib/trees";
import { getSettings } from "@/lib/settings";
import { localMonthKey } from "@/lib/domain/watering";
import { photoUrl } from "@/lib/uploads";
import { getT } from "@/lib/i18n/server";
import { formatDate, formatNumber, pick, translator } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";
import { isActiveSponsor, lastWaterings, monthlyPhotosOf, schoolNames, wateringHistory } from "@/lib/student-trees";
import { bidi, HEALTH_BG, HEALTH_KEY, whenText } from "@/components/app/format";
import { GrowthChart } from "@/components/app/GrowthChart";

export const metadata = { title: "Arbre" };

/**
 * Fiche d'un arbre, consultable à distance par ses parrains actifs.
 * Pas de bouton d'arrosage ici : le scan du QR code est obligatoire.
 */
export default async function TreePage({ params }: { params: Promise<{ id: string }> }) {
  const student = await requireStudent();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  if (!(await isActiveSponsor(student.id, id))) notFound();
  const tree = await getTreeState(id);
  if (!tree) notFound();

  const { t, lang } = await getT(app);
  const c = translator(common, lang);
  const s = await getSettings();
  const now = new Date();
  const [last, history, photos, schools] = await Promise.all([
    lastWaterings([id]),
    wateringHistory(id),
    monthlyPhotosOf(id),
    schoolNames([tree.schoolId]),
  ]);
  const lw = last.get(id);
  const school = schools.get(tree.schoolId);
  const monthDone = photos.some((p) => p.month === localMonthKey(now, s.timezone));
  const gallery = [
    ...photos.slice().reverse().map((p) => ({ key: `m${p.id}`, src: photoUrl(p.photo)!, label: p.month })),
    ...history.filter((h) => h.photo).map((h) => ({ key: `w${h.id}`, src: photoUrl(h.photo)!, label: formatDate(h.at, lang, false, s.timezone) })),
  ];

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
        <div className={`h-3 ${HEALTH_BG[tree.health]}`} />
        <div className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-2xl font-bold">{pick(lang, tree.speciesFr, tree.speciesAr)}</h1>
              <p className="text-sm text-gray-500">
                {t("treeLabel", { code: tree.code })}
                {school ? ` · ${pick(lang, school.nameFr, school.nameAr)}` : ""}
              </p>
            </div>
            <span data-testid="health" className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-white ${HEALTH_BG[tree.health]}`}>
              {c(HEALTH_KEY[tree.health])}
            </span>
          </div>
          <p className="text-sm text-gray-500">{t("plantedOn", { date: formatDate(tree.plantedAt, lang, false, s.timezone) })}</p>
          <p className="text-lg" data-testid="last-watering">
            {lw ? t("lastWateredBy", { when: whenText(t, lw.at, now, lang, s.timezone), name: bidi(lw.by ?? t("byTeam")) }) : t("neverWatered")}
          </p>
          {tree.status === "alive" && (
            <p className="text-lg font-semibold">
              {tree.canWaterNow
                ? t("waterNow")
                : t("nextWatering", { when: whenText(t, tree.nextAllowedAt ?? tree.nextDueAt, now, lang, s.timezone) })}
            </p>
          )}
        </div>
      </section>

      {tree.status === "alive" && (
        <p className="rounded-2xl bg-emerald-50 p-4 text-lg font-medium text-emerald-900 ring-1 ring-emerald-100">{t("scanHint")}</p>
      )}

      {tree.status === "alive" &&
        (monthDone ? (
          <p className="text-center text-base font-medium text-emerald-700">{t("monthlyDone")}</p>
        ) : (
          <Link href={`/app/arbre/${id}/photo`} data-testid="monthly-link"
            className="block rounded-2xl bg-amber-500 py-4 text-center text-xl font-bold text-white active:bg-amber-600">
            {t("takeMonthlyPhoto")}
          </Link>
        ))}

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="mb-2 text-lg font-bold">{t("growth")}</h2>
        {photos.length ? (
          <GrowthChart points={photos.map((p) => ({ month: p.month, heightCm: p.heightCm }))} unit={c("cm")} />
        ) : (
          <p className="text-gray-500">{t("noGrowth")}</p>
        )}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="mb-2 text-lg font-bold">{t("history")}</h2>
        {history.length ? (
          <ul className="divide-y divide-gray-100">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 py-2 text-base">
                <span>
                  {whenText(t, h.at, now, lang, s.timezone)} · <bdi>{h.by ?? t("byTeam")}</bdi>
                  {h.offline && <span className="ms-2 rounded bg-gray-100 px-1.5 text-xs text-gray-600">{t("offlineTag")}</span>}
                </span>
                <span className="shrink-0 text-gray-500" dir="ltr">{t("litersValue", { n: formatNumber(h.liters, lang, 1) })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-500">{t("noHistory")}</p>
        )}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
        <h2 className="mb-2 text-lg font-bold">{t("photos")}</h2>
        {gallery.length ? (
          <div className="grid grid-cols-3 gap-2">
            {gallery.map((g) => (
              <figure key={g.key}>
                {/* eslint-disable-next-line @next/next/no-img-element -- photos déjà compressées, servies telles quelles */}
                <img src={g.src} alt={g.label} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                <figcaption className="mt-0.5 text-center text-xs text-gray-500">{g.label}</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p className="text-gray-500">{t("noPhotos")}</p>
        )}
      </section>
    </div>
  );
}
