import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getPublicTree } from "@/lib/public-stats";
import { parseTreeCode, treeCode } from "@/lib/utils";
import { photoUrl } from "@/lib/uploads";
import { ageYears } from "@/lib/domain/watering";
import { pick, formatDate, formatNumber } from "@/lib/i18n/core";
import { getPublicT, monthLabel } from "@/components/public/i18n";
import { Container, Section, TextLink } from "@/components/public/Section";
import { StatePill } from "@/components/public/Health";
import { GrowthChart } from "@/components/public/GrowthChart";
import { IconArrow, IconCalendar, IconDrop, IconGrowth, IconPeople, IconSapling, IconClock, IconCan } from "@/components/public/Icons";

const load = cache(async (id: number) => getPublicTree(id));

export async function generateMetadata(props: PageProps<"/arbres/[code]">): Promise<Metadata> {
  const { code } = await props.params;
  const id = parseTreeCode(code);
  if (!id) return {};
  const detail = await load(id);
  if (!detail) return {};
  const { t, lang } = await getPublicT();
  const title = t("treeTitle", { code: detail.tree.code });
  const description = t("treeMetaDesc", {
    species: pick(lang, detail.tree.speciesFr, detail.tree.speciesAr),
    school: pick(lang, detail.school.nameFr, detail.school.nameAr),
  });
  const last = detail.photos.at(-1);
  return {
    title,
    description,
    openGraph: { title, description, images: last ? [{ url: photoUrl(last.photo)! }] : undefined },
  };
}

/** Fiche publique d'un arbre : état, arrosages, croissance, photos, parrains (prénom + initiale). */
export default async function TreePage(props: PageProps<"/arbres/[code]">) {
  const { code } = await props.params;
  const id = parseTreeCode(decodeURIComponent(code));
  if (!id) notFound();
  if (code !== treeCode(id)) redirect(`/arbres/${treeCode(id)}`); // adresse canonique AC-0012
  const detail = await load(id);
  if (!detail) notFound();

  const { t, c, lang } = await getPublicT();
  const { tree, school, photos, sponsors, replacedBy, replaces } = detail;
  const schoolName = pick(lang, school.nameFr, school.nameAr);
  const species = pick(lang, tree.speciesFr, tree.speciesAr);
  const latest = photos.at(-1);
  const ageDays = Math.floor(ageYears(tree.plantedAt, new Date()) * 365.25);
  const gain = photos.length >= 2 ? Math.max(0, photos[photos.length - 1].heightCm - photos[0].heightCm) : null;

  const facts = [
    { icon: <IconCalendar />, label: t("treePlanted"), value: formatDate(tree.plantedAt, lang) },
    { icon: <IconSapling />, label: t("treeAge"), value: t("treeAgeDays", { n: formatNumber(ageDays, lang) }) },
    {
      icon: <IconClock />,
      label: t("treeLastWatering"),
      value: tree.lastWateredAt ? formatDate(tree.lastWateredAt, lang) : t("treeNeverWatered"),
    },
    { icon: <IconDrop />, label: t("treeWaterings"), value: formatNumber(detail.waterings, lang) },
    { icon: <IconCan />, label: t("kpiLiters"), value: `${formatNumber(detail.liters, lang)} ${t("unitL")}` },
    {
      icon: <IconGrowth />,
      label: t("treeHeight"),
      value: tree.lastHeightCm != null ? `${formatNumber(tree.lastHeightCm, lang)} ${t("unitCm")}` : "—",
    },
  ];

  return (
    <>
      <Container className="pt-8 sm:pt-12">
        <TextLink back href={`/colleges/${school.id}`}>{t("treeBackSchool", { name: schoolName })}</TextLink>

        {/* Arbre mort ou remplacé */}
        {tree.status !== "alive" && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-(--sand) px-5 py-4 text-sm">
            <p>{replacedBy ? t("treeReplaced") : t("treeDead")}</p>
            {replacedBy && (
              <Link href={`/arbres/${replacedBy.code}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-(--leaf-deep) px-4 py-2 font-medium text-white hover:bg-(--leaf)">
                {t("treeSeeNew", { code: replacedBy.code })}
                <IconArrow />
              </Link>
            )}
          </div>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:gap-10">
          <div className="relative overflow-hidden rounded-[32px] bg-(--leaf-soft)">
            {latest ? (
              // eslint-disable-next-line @next/next/no-img-element -- photo déjà compressée par savePhoto()
              <img src={photoUrl(latest.photo)!} alt={t("treeAlt", { code: tree.code, month: monthLabel(latest.month, lang, false) })}
                className="aspect-[4/3] h-full w-full object-cover" />
            ) : (
              <div className="grid aspect-[4/3] place-items-center text-(--leaf)">
                <IconSapling className="size-14" />
              </div>
            )}
          </div>

          <div className="flex flex-col">
            <p className="text-sm text-(--muted)">{schoolName}</p>
            <h1 className="num mt-1 text-4xl font-semibold tracking-tight sm:text-5xl">{tree.code}</h1>
            <p className="mt-2 text-lg">{species}</p>
            <div className="mt-4"><StatePill health={tree.health} t={t} /></div>
            {replaces && (
              <p className="mt-4 text-sm text-(--muted)">
                <Link href={`/arbres/${replaces.code}`} className="underline underline-offset-2 hover:text-(--ink)">
                  {t("treeReplaces", { code: replaces.code })}
                </Link>
              </p>
            )}

            <dl className="mt-6 divide-y divide-(--line) rounded-[28px] border border-(--line) bg-white">
              {facts.map((f) => (
                <div key={f.label} className="flex items-center gap-3 px-5 py-3.5">
                  <span className="text-(--leaf-deep)">{f.icon}</span>
                  <dt className="flex-1 text-sm text-(--muted)">{f.label}</dt>
                  <dd className="num text-end text-[15px] font-medium">{f.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Container>

      <Section id="croissance" title={t("treeGrowthTitle")}
        lead={gain != null ? t("treeGrowthGain", { n: formatNumber(gain, lang) }) : undefined}>
        <div className="rounded-[28px] border border-(--line) bg-white p-4 sm:p-8">
          {photos.length >= 2 ? (
            <>
              <GrowthChart points={photos} lang={lang} unit={c("cm")} label={t("treeGrowthTitle")}
                width={360} height={230} className="sm:hidden" />
              <GrowthChart points={photos} lang={lang} unit={c("cm")} label={t("treeGrowthTitle")}
                width={1000} height={300} className="hidden sm:block" />
            </>
          ) : (
            <p className="py-8 text-center text-(--muted)">{t("treeGrowthEmpty")}</p>
          )}
        </div>
      </Section>

      <Section id="photos" title={t("treePhotosTitle")}>
        {photos.length ? (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {[...photos].reverse().map((p) => (
              <li key={p.month} className="overflow-hidden rounded-[22px] border border-(--line) bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element -- photo déjà compressée par savePhoto() */}
                <img src={photoUrl(p.photo)!} alt={t("treeAlt", { code: tree.code, month: monthLabel(p.month, lang, false) })}
                  loading="lazy" className="aspect-[4/3] w-full object-cover" />
                <div className="flex items-baseline justify-between px-4 py-3 text-sm">
                  <span className="font-medium">{monthLabel(p.month, lang, false)}</span>
                  <span className="num text-(--muted)">{formatNumber(p.heightCm, lang)} {t("unitCm")}</span>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-[28px] border border-dashed border-(--line) bg-white p-8 text-center text-(--muted)">{t("treePhotosEmpty")}</p>
        )}
      </Section>

      <Section id="parrains" title={t("treeSponsorsTitle")} lead={sponsors.length ? t("treeSponsorsLead") : undefined}>
        {sponsors.length ? (
          <ul className="flex flex-wrap gap-2.5">
            {sponsors.map((name) => (
              <li key={name} className="inline-flex items-center gap-2 rounded-full border border-(--line) bg-white py-2 pe-4 ps-2">
                <span className="grid size-8 place-items-center rounded-full bg-(--leaf-soft) text-(--leaf-deep)">
                  <IconPeople className="size-4" />
                </span>
                <bdi className="font-medium">{name}</bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-(--muted)">{t("treeNoSponsor")}</p>
        )}
      </Section>
    </>
  );
}
