import type { Metadata } from "next";
import { getPublicData } from "@/lib/public-stats";
import { getPublicT } from "@/components/public/i18n";
import { Container } from "@/components/public/Section";
import { MapClient } from "@/components/public/MapClient";
import { mapProps } from "@/components/public/map-data";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getPublicT();
  return {
    title: t("mapPageTitle"),
    description: t("metaMapDesc"),
    openGraph: { title: t("mapPageTitle"), description: t("metaMapDesc") },
  };
}

/** Grande carte : collèges, arbres colorés par état, filtre par collège. */
export default async function MapPage() {
  const { t, lang } = await getPublicT();
  const data = await getPublicData();
  return (
    <Container className="pt-8 sm:pt-12">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("mapPageTitle")}</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-(--muted)">{t("mapPageLead")}</p>
      <MapClient {...mapProps(data, lang, t)} withFilter
        className="mt-6 h-[calc(100svh-15rem)] min-h-[440px] overflow-hidden rounded-[28px] border border-(--line)" />
    </Container>
  );
}
