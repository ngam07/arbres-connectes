import type { Metadata } from "next";
import Link from "next/link";
import { getPublicData, rankSchools } from "@/lib/public-stats";
import { pick, formatNumber } from "@/lib/i18n/core";
import { getPublicT } from "@/components/public/i18n";
import { Container, Section } from "@/components/public/Section";
import { SchoolCard } from "@/components/public/Cards";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getPublicT();
  return {
    title: t("schoolsPageTitle"),
    description: t("metaSchoolsDesc"),
    openGraph: { title: t("schoolsPageTitle"), description: t("metaSchoolsDesc") },
  };
}

/** Liste des collèges + classement amical. */
export default async function SchoolsPage() {
  const { t, lang } = await getPublicT();
  const data = await getPublicData();
  const ranked = rankSchools(data.schools);
  const rankOf = new Map(ranked.map((s, i) => [s.id, i + 1]));

  return (
    <>
      <Container className="pt-8 sm:pt-12">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("schoolsPageTitle")}</h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-(--muted)">{t("schoolsPageLead")}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {data.schools.map((s) => (
            <SchoolCard key={s.id} school={s} lang={lang} t={t} rank={rankOf.get(s.id)} />
          ))}
        </div>
      </Container>

      <Section id="classement" title={t("rankingTitle")} lead={t("rankingLead")}>
        <ol className="overflow-hidden rounded-[28px] border border-(--line) bg-white">
          {ranked.map((s, i) => (
            <li key={s.id} className="border-b border-(--line) last:border-b-0">
              <Link href={`/colleges/${s.id}`} className="flex items-center gap-4 px-5 py-4 hover:bg-(--page) sm:px-6">
                <span className={`num grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                  i === 0 ? "bg-(--leaf-deep) text-white" : "bg-(--sand)"}`}>
                  {i === 0 ? t("rankingFirst") : t("rankingPlace", { n: formatNumber(i + 1, lang) })}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{pick(lang, s.nameFr, s.nameAr)}</span>
                  {/* Barre de progression « arrosés à temps » */}
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-(--sand)">
                    <span className="block h-full rounded-full bg-(--green)" style={{ width: `${s.indicators.onTimePct}%` }} />
                  </span>
                </span>
                <span className="num shrink-0 text-end">
                  <span className="text-xl font-semibold">{formatNumber(s.indicators.onTimePct, lang)}</span>
                  <span className="ms-0.5 text-sm text-(--muted)">{t("unitPct")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
