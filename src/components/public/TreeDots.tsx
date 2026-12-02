import Link from "next/link";
import type { PublicSchool, PublicTree } from "@/lib/public-stats";
import { pick, formatNumber, type Lang } from "@/lib/i18n/core";
import { HEALTH_ORDER, healthLabel, type PublicT } from "./i18n";
import { healthVar } from "./Health";

/**
 * « Chaque point est un arbre » : tous les arbres du projet, regroupés par collège,
 * colorés selon leur état. Résumé lisible par les lecteurs d'écran.
 */
export function TreeDots({ schools, trees, lang, t }: { schools: PublicSchool[]; trees: PublicTree[]; lang: Lang; t: PublicT }) {
  const counts = { green: 0, orange: 0, red: 0, dead: 0 };
  for (const tr of trees) counts[tr.health]++;
  const order = Object.fromEntries(HEALTH_ORDER.map((h, i) => [h, i]));
  const n = (v: number) => formatNumber(v, lang);

  return (
    <figure className="rounded-[32px] border border-(--line) bg-white p-5 sm:p-7">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-base font-semibold">{t("dotsTitle")}</span>
        <span className="num text-sm text-(--muted)">{t("mapTreesCount", { n: n(trees.length) })}</span>
      </figcaption>
      <p className="sr-only">
        {t("dotsSummary", { total: n(trees.length), green: n(counts.green), orange: n(counts.orange), red: n(counts.red), dead: n(counts.dead) })}
      </p>
      <div className="mt-5 space-y-4" aria-hidden="true">
        {schools.map((s) => {
          const list = trees.filter((tr) => tr.schoolId === s.id).sort((a, b) => order[a.health] - order[b.health]);
          return (
            <div key={s.id}>
              <Link href={`/colleges/${s.id}`} tabIndex={-1} className="text-xs font-medium text-(--muted) hover:text-(--leaf-deep)">
                {pick(lang, s.nameFr, s.nameAr)}
              </Link>
              <div className="mt-1.5 flex flex-wrap gap-[5px]">
                {list.map((tr) => (
                  <span key={tr.id} title={`${tr.code} · ${healthLabel(t, tr.health)}`}
                    className="size-[11px] rounded-full sm:size-3"
                    style={{ background: healthVar[tr.health] }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </figure>
  );
}
