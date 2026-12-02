import type { Metadata } from "next";
import Link from "next/link";
import { getPublicData } from "@/lib/public-stats";
import { formatNumber } from "@/lib/i18n/core";
import { getPublicT } from "@/components/public/i18n";
import { Container, Section, TextLink } from "@/components/public/Section";
import { KpiGrid, Kpi } from "@/components/public/Kpi";
import { HealthBar } from "@/components/public/Health";
import { TreeDots } from "@/components/public/TreeDots";
import { SchoolCard } from "@/components/public/Cards";
import { MapClient } from "@/components/public/MapClient";
import { mapProps } from "@/components/public/map-data";
import { IconArrow, IconSchool } from "@/components/public/Icons";

export async function generateMetadata(): Promise<Metadata> {
  const { t, c, lang } = await getPublicT();
  return {
    title: { absolute: `${c("appName")} — ${t("metaHomeTitle")}` },
    description: t("metaHomeDesc"),
    openGraph: {
      type: "website",
      siteName: c("appName"),
      title: t("metaHomeTitle"),
      description: t("metaHomeDesc"),
      locale: lang === "ar" ? "ar_MR" : "fr_FR",
    },
  };
}

/** Accueil du site public : accroche, arbres en points, indicateurs, carte, collèges. */
export default async function HomePage() {
  const { t, lang } = await getPublicT();
  const data = await getPublicData();
  const { totals } = data;

  return (
    <>
      {/* Accroche + « chaque point est un arbre » */}
      <Container className="pt-10 sm:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
          <div>
            <h1 className="text-[2.15rem] font-semibold leading-[1.12] tracking-tight text-balance sm:text-5xl lg:text-[3.4rem]">
              {t("homeTitle")}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-(--muted) sm:text-lg">{t("homeLead")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/carte"
                className="inline-flex items-center gap-2 rounded-full bg-(--leaf-deep) px-5 py-3 text-sm font-medium text-white hover:bg-(--leaf)">
                {t("homeCtaMap")}
                <IconArrow />
              </Link>
              <Link href="/colleges"
                className="inline-flex items-center gap-2 rounded-full border border-(--line) bg-white px-5 py-3 text-sm font-medium hover:border-(--leaf)">
                {t("homeCtaSchools")}
              </Link>
            </div>
          </div>
          <TreeDots schools={data.schools} trees={data.trees} lang={lang} t={t} />
        </div>
      </Container>

      <Section id="resultats" title={t("resultsTitle")} lead={t("resultsLead")}>
        <KpiGrid ind={totals} lang={lang} t={t}
          last={<Kpi icon={<IconSchool />} label={t("kpiSchools")} value={formatNumber(totals.schools, lang)} />} />
      </Section>

      <Section id="etat" title={t("statusTitle")} lead={t("statusLead")}>
        <div className="rounded-[28px] border border-(--line) bg-white p-6 sm:p-8">
          <HealthBar counts={totals.byHealth} lang={lang} t={t} />
        </div>
      </Section>

      <Section id="carte" title={t("mapTitle")} lead={t("mapLead")} action={<TextLink href="/carte">{t("mapOpen")}</TextLink>}>
        <MapClient {...mapProps(data, lang, t)} compact
          className="h-[340px] overflow-hidden rounded-[28px] border border-(--line) sm:h-[420px]" />
      </Section>

      <Section id="colleges" title={t("schoolsTitle")} action={<TextLink href="/colleges">{t("schoolsAll")}</TextLink>}>
        <div className="grid gap-4 sm:grid-cols-2">
          {data.schools.map((s) => (
            <SchoolCard key={s.id} school={s} lang={lang} t={t} />
          ))}
        </div>
      </Section>
    </>
  );
}
