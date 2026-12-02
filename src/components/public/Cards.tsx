import Link from "next/link";
import type { PublicSchool, PublicTree } from "@/lib/public-stats";
import { pick, formatNumber, type Lang } from "@/lib/i18n/core";
import { photoUrl } from "@/lib/uploads";
import type { PublicT } from "./i18n";
import { HealthBar, StatePill } from "./Health";
import { IconArrow, IconSapling } from "./Icons";

/** Carte d'un collège : nom, répartition des états, trois chiffres clés. */
export function SchoolCard({ school, lang, t, rank }: { school: PublicSchool; lang: Lang; t: PublicT; rank?: number }) {
  const i = school.indicators;
  const n = (v: number) => formatNumber(v, lang);
  const stats = [
    { label: t("kpiAlive"), value: n(i.alive), unit: "" },
    { label: t("kpiSurvival"), value: n(i.survivalPct), unit: t("unitPct") },
    { label: t("kpiOnTime"), value: n(i.onTimePct), unit: t("unitPct") },
  ];
  return (
    <Link href={`/colleges/${school.id}`}
      className="group flex flex-col rounded-[28px] border border-(--line) bg-white p-6 transition-shadow hover:shadow-[0_10px_30px_rgb(21_48_31/0.08)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{pick(lang, school.nameFr, school.nameAr)}</h3>
          <p className="num mt-0.5 text-sm text-(--muted)">{t("mapTreesCount", { n: n(i.planted) })}</p>
        </div>
        {rank != null && (
          <span title={t("rankingTitle")}
            className="num grid h-9 min-w-9 shrink-0 place-items-center rounded-full bg-(--sand) px-2 text-sm font-semibold">
            {rank === 1 ? t("rankingFirst") : t("rankingPlace", { n: formatNumber(rank, lang) })}
          </span>
        )}
      </div>
      <div className="mt-5">
        <HealthBar counts={i.byHealth} lang={lang} t={t} compact />
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.label}>
            <dt className="text-xs text-(--muted)">{s.label}</dt>
            <dd className="num mt-0.5 text-xl font-semibold">
              {s.value}
              {s.unit && <span className="ms-0.5 text-sm font-medium text-(--muted)">{s.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-(--leaf-deep)">
        {t("schoolOpen")}
        <IconArrow className="size-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
      </span>
    </Link>
  );
}

/** Vignette d'un arbre : dernière photo, code, espèce, état. */
export function TreeCard({ tree, lang, t }: { tree: PublicTree; lang: Lang; t: PublicT }) {
  const src = photoUrl(tree.lastPhoto);
  return (
    <Link href={`/arbres/${tree.code}`}
      className="group overflow-hidden rounded-[22px] border border-(--line) bg-white transition-shadow hover:shadow-[0_10px_30px_rgb(21_48_31/0.08)]">
      <div className="relative aspect-[4/3] bg-(--leaf-soft)">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- photos déjà compressées (WebP) par savePhoto()
          <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full place-items-center text-(--leaf)">
            <IconSapling className="size-8" />
            <span className="sr-only">{t("noPhoto")}</span>
          </div>
        )}
        <span className="absolute start-2 top-2">
          <StatePill health={tree.health} t={t} />
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          <p className="num text-sm font-semibold">{tree.code}</p>
          <p className="truncate text-xs text-(--muted)">{pick(lang, tree.speciesFr, tree.speciesAr)}</p>
        </div>
        {tree.lastHeightCm != null && (
          <p className="num shrink-0 text-sm font-medium">
            {formatNumber(tree.lastHeightCm, lang)}
            <span className="ms-0.5 text-xs text-(--muted)">{t("unitCm")}</span>
          </p>
        )}
      </div>
    </Link>
  );
}
