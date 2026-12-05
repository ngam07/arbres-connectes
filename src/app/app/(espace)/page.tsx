import Link from "next/link";
import { inArray } from "drizzle-orm";
import { schema } from "@/db";
import { requireStudent } from "@/lib/auth/dal";
import { getTreeStates } from "@/lib/trees";
import { getSettings } from "@/lib/settings";
import { localMonthKey } from "@/lib/domain/watering";
import { getT } from "@/lib/i18n/server";
import { formatNumber, pick, translator } from "@/lib/i18n/core";
import { app } from "@/lib/i18n/dict/app";
import { common } from "@/lib/i18n/dict/common";
import { activeSponsorshipsOf, lastWaterings, schoolNames, treesWithPhotoForMonth } from "@/lib/student-trees";
import { publicName } from "@/lib/utils";
import { getMyScore } from "@/lib/scores";
import { bidi, HEALTH_BG, HEALTH_KEY, whenText } from "@/components/app/format";
import { PushButton } from "@/components/app/PushButton";

export const metadata = { title: "Mes arbres" };

/** Accueil « Mes arbres » : chaque arbre parrainé activement, son état et le prochain arrosage. */
export default async function MyTrees() {
  const student = await requireStudent();
  const { t, lang } = await getT(app);
  const c = translator(common, lang);
  const s = await getSettings();
  const now = new Date();

  const sponsorships = await activeSponsorshipsOf(student.id);
  const ids = sponsorships.map((x) => x.treeId);
  const temporary = new Map(sponsorships.map((x) => [x.treeId, x.temporary]));
  const month = localMonthKey(now, s.timezone);
  const states = ids.length ? await getTreeStates(inArray(schema.trees.id, ids), s) : [];
  const [last, schools, withPhoto, score] = await Promise.all([
    lastWaterings(ids),
    schoolNames(states.map((x) => x.schoolId)),
    treesWithPhotoForMonth(ids, month),
    getMyScore(student.id, student.schoolId, s),
  ]);
  const missingPhoto = states.filter((x) => x.status === "alive" && !withPhoto.has(x.id));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("hello", { name: bidi(publicName(student.firstName)) })}</h1>

      <Link href="/app/scan" data-testid="scan-button"
        className="block rounded-3xl bg-emerald-600 px-6 py-6 text-center text-2xl font-bold text-white shadow-sm active:bg-emerald-700">
        {t("scanToWater")}
      </Link>

      {score && (
        <section data-testid="my-score" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-gray-600">{t("myScore")}</h2>
            <p className="text-sm font-medium text-emerald-700">
              {score.rank === 1
                ? t("scoreRankFirst", { of: formatNumber(score.of, lang) })
                : t("scoreRank", { rank: formatNumber(score.rank, lang), of: formatNumber(score.of, lang) })}
            </p>
          </div>
          <p className="mt-1 text-3xl font-bold text-emerald-800">{t("scorePoints", { n: formatNumber(score.totals.points, lang) })}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${score.totals.regularity}%` }} />
          </div>
          <p className="mt-1 text-sm text-gray-700">
            {t("scoreRegularity", { n: formatNumber(score.totals.regularity, lang) })} ·{" "}
            {t("scoreDetail", { onTime: formatNumber(score.totals.onTime, lang), photos: formatNumber(score.totals.photos, lang) })}
          </p>
          <p className="mt-2 text-xs text-gray-500">{t("scoreHint")}</p>
        </section>
      )}

      {missingPhoto.length > 0 && (
        <div data-testid="photo-banner" className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="text-lg font-semibold text-amber-900">{t("photoMissingBanner", { n: missingPhoto.length })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {missingPhoto.map((x) => (
              <Link key={x.id} href={`/app/arbre/${x.id}/photo`}
                className="rounded-xl bg-amber-500 px-4 py-2 text-base font-semibold text-white active:bg-amber-600">
                {t("takeMonthlyPhoto")} · {x.code}
              </Link>
            ))}
          </div>
        </div>
      )}

      {states.length === 0 && <p className="rounded-2xl bg-white p-6 text-center text-lg text-gray-600">{t("noTrees")}</p>}

      <ul className="space-y-3">
        {states.map((x) => {
          const lw = last.get(x.id);
          const school = schools.get(x.schoolId);
          return (
            <li key={x.id}>
              <Link href={`/app/arbre/${x.id}`} data-testid={`tree-${x.id}`}
                className="flex overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5 active:bg-gray-50">
                <span className={`w-3 shrink-0 ${HEALTH_BG[x.health]}`} aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xl font-bold">{pick(lang, x.speciesFr, x.speciesAr)}</p>
                      <p className="text-sm text-gray-500">
                        {t("treeLabel", { code: x.code })}
                        {school ? ` · ${pick(lang, school.nameFr, school.nameAr)}` : ""}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold text-white ${HEALTH_BG[x.health]}`}>
                      {c(HEALTH_KEY[x.health])}
                    </span>
                  </div>
                  <p className="text-base">
                    {lw
                      ? t("lastWateredBy", { when: whenText(t, lw.at, now, lang, s.timezone), name: bidi(lw.by ?? t("byTeam")) })
                      : t("neverWatered")}
                  </p>
                  {x.status === "alive" && (
                    <p className={`text-base font-semibold ${x.canWaterNow ? "text-emerald-700" : "text-gray-700"}`}>
                      {x.canWaterNow
                        ? t("waterNow")
                        : t("nextWatering", { when: whenText(t, x.nextAllowedAt ?? x.nextDueAt, now, lang, s.timezone) })}
                    </p>
                  )}
                  {temporary.get(x.id) && <p className="text-sm font-medium text-sky-700">{t("temporary")}</p>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="pt-2">
        <PushButton lang={lang} vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? ""} />
      </div>
    </div>
  );
}
