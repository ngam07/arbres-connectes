import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublicData, rankSchools } from "@/lib/public-stats";
import { pick, formatNumber } from "@/lib/i18n/core";
import { getPublicT } from "@/components/public/i18n";
import { Container, Section, TextLink } from "@/components/public/Section";
import { KpiGrid, Kpi } from "@/components/public/Kpi";
import { HealthBar } from "@/components/public/Health";
import { TreeCard } from "@/components/public/Cards";
import { MapClient } from "@/components/public/MapClient";
import { mapProps } from "@/components/public/map-data";
import { IconSchool } from "@/components/public/Icons";

// Une seule lecture par requête, partagée entre generateMetadata et la page
const load = cache(async () => getPublicData());

async function findSchool(idParam: string) {
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) return null;
  const data = await load();
  const school = data.schools.find((s) => s.id === id);
  return school ? { data, school } : null;
}

export async function generateMetadata(props: PageProps<"/colleges/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const { t, lang } = await getPublicT();
  const found = await findSchool(id);
  if (!found) return {};
  const name = pick(lang, found.school.nameFr, found.school.nameAr);
  const description = t("schoolMetaDesc", { name });
  return { title: name, description, openGraph: { title: name, description } };
}

/** Page d'un collège : indicateurs, carte, arbres, place au classement. */
export default async function SchoolPage(props: PageProps<"/colleges/[id]">) {
  const { id } = await props.params;
  const { t, lang } = await getPublicT();
  const found = await findSchool(id);
  if (!found) notFound();
  const { data, school } = found;
  const ranked = rankSchools(data.schools);
  const rank = ranked.findIndex((s) => s.id === school.id) + 1;
  // Arbres par code, les arbres morts ou remplacés en dernier
  const trees = data.trees
    .filter((tr) => tr.schoolId === school.id)
    .sort((a, b) => Number(a.health === "dead") - Number(b.health === "dead") || a.id - b.id);
  const name = pick(lang, school.nameFr, school.nameAr);

  return (
    <>
      <Container className="pt-8 sm:pt-12">
        <TextLink back href="/colleges">{t("schoolsAll")}</TextLink>
        <div className="mt-4 flex items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-(--leaf-soft) text-(--leaf-deep)">
            <IconSchool className="size-7" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{name}</h1>
            <p className="num mt-1 text-sm text-(--muted)">
              {t("schoolRank", { rank: formatNumber(rank, lang), total: formatNumber(ranked.length, lang) })}
            </p>
          </div>
        </div>
        <div className="mt-8">
          <KpiGrid ind={school.indicators} lang={lang} t={t}
            last={<Kpi icon={<IconSchool />} label={t("rankingTitle")} value={formatNumber(rank, lang)}
              unit={`/ ${formatNumber(ranked.length, lang)}`} />} />
        </div>
        <div className="mt-4 rounded-[28px] border border-(--line) bg-white p-6 sm:p-8">
          <HealthBar counts={school.indicators.byHealth} lang={lang} t={t} />
        </div>
      </Container>

      <Section id="carte" title={t("schoolMapTitle")}>
        <MapClient {...mapProps(data, lang, t, school.id)} focusSchoolId={school.id}
          className="h-[360px] overflow-hidden rounded-[28px] border border-(--line) sm:h-[440px]" />
      </Section>

      <Section id="arbres" title={t("schoolTreesTitle")} lead={t("mapTreesCount", { n: formatNumber(trees.length, lang) })}>
        {trees.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {trees.map((tr) => (
              <TreeCard key={tr.id} tree={tr} lang={lang} t={t} />
            ))}
          </div>
        ) : (
          <p className="rounded-[28px] border border-dashed border-(--line) bg-white p-8 text-center text-(--muted)">{t("noTrees")}</p>
        )}
      </Section>
    </>
  );
}
