import "server-only";
import { pick, formatNumber, type Lang } from "@/lib/i18n/core";
import type { PublicData } from "@/lib/public-stats";
import type { PublicMapProps } from "./map-types";
import { healthLabel, type PublicT } from "./i18n";

/** Prépare les props de la carte (textes déjà traduits, aucune donnée personnelle). */
export function mapProps(data: PublicData, lang: Lang, t: PublicT, onlySchoolId?: number): Omit<PublicMapProps, "className"> {
  const schools = onlySchoolId ? data.schools.filter((s) => s.id === onlySchoolId) : data.schools;
  const ids = new Set(schools.map((s) => s.id));
  return {
    lang,
    center: { lat: data.city.lat, lng: data.city.lng },
    schools: schools.map((s) => ({
      id: s.id,
      name: pick(lang, s.nameFr, s.nameAr),
      lat: s.lat,
      lng: s.lng,
      href: `/colleges/${s.id}`,
      treeCount: t("mapTreesCount", { n: formatNumber(s.indicators.planted, lang) }),
      health: s.indicators.byHealth,
    })),
    trees: data.trees
      .filter((tr) => ids.has(tr.schoolId))
      .map((tr) => ({
        id: tr.id,
        code: tr.code,
        schoolId: tr.schoolId,
        lat: tr.lat,
        lng: tr.lng,
        health: tr.health,
        species: pick(lang, tr.speciesFr, tr.speciesAr),
        href: `/arbres/${tr.code}`,
      })),
    labels: {
      legend: t("mapLegend"),
      school: t("mapSchool"),
      schoolRing: t("mapSchoolRing"),
      openTree: t("mapOpenTree"),
      openSchool: t("schoolOpen"),
      filter: t("mapFilter"),
      allSchools: t("schoolsAll"),
      health: {
        green: healthLabel(t, "green"),
        orange: healthLabel(t, "orange"),
        red: healthLabel(t, "red"),
        dead: healthLabel(t, "dead"),
      },
    },
  };
}
