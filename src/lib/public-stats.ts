/**
 * Données du site public — agrégées en quelques requêtes (jamais une requête par arbre).
 *
 * Règles :
 * - L'état d'un arbre vient TOUJOURS de getTreeStates() (source unique).
 * - Aucun nom complet ni numéro de collégien ne sort d'ici : seulement publicName().
 */
import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getTreeStates, getTreeState, activeSponsorshipWhere, type TreeState } from "@/lib/trees";
import { ageYears } from "@/lib/domain/watering";
import type { TreeHealth } from "@/lib/domain/watering";
import { treePosition } from "@/lib/domain/placement";
import { publicName, treeCode } from "@/lib/utils";

export type HealthCounts = Record<TreeHealth, number>;

export type Indicators = {
  planted: number;
  alive: number;
  /** % d'arbres plantés encore vivants */
  survivalPct: number;
  /** Somme co2KgPerYear × âge (années) des arbres vivants */
  co2Kg: number;
  waterings: number;
  liters: number;
  /** cm gagnés en moyenne depuis la première mesure (arbres vivants mesurés au moins deux fois) */
  growthCm: number;
  /** % des arbres vivants arrosés à temps (vert) — sert au classement amical */
  onTimePct: number;
  byHealth: HealthCounts;
};

export type PublicSchool = {
  id: number;
  nameFr: string;
  nameAr: string;
  lat: number;
  lng: number;
  indicators: Indicators;
};

export type PublicTree = {
  id: number;
  code: string;
  schoolId: number;
  speciesFr: string;
  speciesAr: string;
  health: TreeHealth;
  lat: number;
  lng: number;
  lastPhoto: string | null;
  lastHeightCm: number | null;
};

export type PublicCity = { nameFr: string; nameAr: string; lat: number; lng: number };

export type PublicData = {
  city: PublicCity;
  totals: Indicators & { schools: number };
  schools: PublicSchool[];
  trees: PublicTree[];
};

const emptyHealth = (): HealthCounts => ({ green: 0, orange: 0, red: 0, dead: 0 });

type TreeExtra = { waterings: number; liters: number; growth: number | null; lastPhoto: string | null };

/** Agrège les indicateurs d'un ensemble d'arbres. */
function indicatorsOf(states: TreeState[], extra: Map<number, TreeExtra>, now: Date): Indicators {
  const byHealth = emptyHealth();
  let alive = 0;
  let co2 = 0;
  let waterings = 0;
  let liters = 0;
  let growthSum = 0;
  let growthN = 0;
  for (const t of states) {
    byHealth[t.health]++;
    const x = extra.get(t.id);
    waterings += x?.waterings ?? 0;
    liters += x?.liters ?? 0;
    if (t.status === "alive") {
      alive++;
      co2 += t.co2KgPerYear * ageYears(t.plantedAt, now);
      if (x?.growth != null) {
        growthSum += x.growth;
        growthN++;
      }
    }
  }
  const planted = states.length;
  return {
    planted,
    alive,
    survivalPct: planted ? (alive / planted) * 100 : 0,
    co2Kg: co2,
    waterings,
    liters,
    growthCm: growthN ? growthSum / growthN : 0,
    onTimePct: alive ? (byHealth.green / alive) * 100 : 0,
    byHealth,
  };
}

/** Arrosages, litres, croissance et dernière photo de chaque arbre — 2 requêtes groupées. */
async function treeExtras(): Promise<Map<number, TreeExtra>> {
  const [water, photos] = await Promise.all([
    db
      .select({
        treeId: schema.waterings.treeId,
        n: sql<number>`count(*)::int`,
        liters: sql<number>`coalesce(sum(${schema.waterings.liters}), 0)::float`,
      })
      .from(schema.waterings)
      .groupBy(schema.waterings.treeId),
    db
      .select({
        treeId: schema.monthlyPhotos.treeId,
        n: sql<number>`count(*)::int`,
        first: sql<number>`(array_agg(${schema.monthlyPhotos.heightCm} order by ${schema.monthlyPhotos.month} asc))[1]`,
        last: sql<number>`(array_agg(${schema.monthlyPhotos.heightCm} order by ${schema.monthlyPhotos.month} desc))[1]`,
        photo: sql<string>`(array_agg(${schema.monthlyPhotos.photo} order by ${schema.monthlyPhotos.month} desc))[1]`,
      })
      .from(schema.monthlyPhotos)
      .groupBy(schema.monthlyPhotos.treeId),
  ]);
  const map = new Map<number, TreeExtra>();
  const get = (id: number) => {
    let e = map.get(id);
    if (!e) map.set(id, (e = { waterings: 0, liters: 0, growth: null, lastPhoto: null }));
    return e;
  };
  for (const w of water) {
    const e = get(w.treeId);
    e.waterings = w.n;
    e.liters = Number(w.liters);
  }
  for (const p of photos) {
    const e = get(p.treeId);
    e.lastPhoto = p.photo;
    if (p.n >= 2) e.growth = Math.max(0, Number(p.last) - Number(p.first));
  }
  return map;
}

/** Tout ce que montrent l'accueil, la carte et les pages collèges. */
export async function getPublicData(): Promise<PublicData> {
  const now = new Date();
  const [states, extras, schoolRows, cityRows] = await Promise.all([
    getTreeStates(),
    treeExtras(),
    db
      .select()
      .from(schema.schools)
      .where(eq(schema.schools.active, true))
      .orderBy(asc(schema.schools.id)),
    db.select().from(schema.cities).orderBy(asc(schema.cities.id)).limit(1),
  ]);

  const schoolIds = new Set(schoolRows.map((s) => s.id));
  const visible = states.filter((t) => schoolIds.has(t.schoolId));

  // Position stable de chaque arbre : rang dans son collège (ordre des ID)
  const rank = new Map<number, number>();
  const schoolById = new Map(schoolRows.map((s) => [s.id, s]));
  const trees: PublicTree[] = visible.map((t) => {
    const r = rank.get(t.schoolId) ?? 0;
    rank.set(t.schoolId, r + 1);
    const pos = treePosition(schoolById.get(t.schoolId)!, r);
    const x = extras.get(t.id);
    return {
      id: t.id,
      code: t.code,
      schoolId: t.schoolId,
      speciesFr: t.speciesFr,
      speciesAr: t.speciesAr,
      health: t.health,
      lat: pos.lat,
      lng: pos.lng,
      lastPhoto: x?.lastPhoto ?? null,
      lastHeightCm: t.lastHeightCm,
    };
  });

  const schools: PublicSchool[] = schoolRows.map((s) => ({
    id: s.id,
    nameFr: s.nameFr,
    nameAr: s.nameAr,
    lat: s.lat,
    lng: s.lng,
    indicators: indicatorsOf(
      visible.filter((t) => t.schoolId === s.id),
      extras,
      now,
    ),
  }));

  const c = cityRows[0];
  const city: PublicCity = c
    ? { nameFr: c.nameFr, nameAr: c.nameAr, lat: c.lat, lng: c.lng }
    : {
        nameFr: "",
        nameAr: "",
        lat: schools[0]?.lat ?? 0,
        lng: schools[0]?.lng ?? 0,
      };

  return {
    city,
    totals: { ...indicatorsOf(visible, extras, now), schools: schools.length },
    schools,
    trees,
  };
}

/** Classement amical : part d'arbres arrosés à temps, puis taux de survie. */
export function rankSchools(schools: PublicSchool[]): PublicSchool[] {
  return [...schools].sort(
    (a, b) =>
      b.indicators.onTimePct - a.indicators.onTimePct ||
      b.indicators.survivalPct - a.indicators.survivalPct ||
      a.id - b.id,
  );
}

export type PublicTreeDetail = {
  tree: TreeState;
  school: { id: number; nameFr: string; nameAr: string };
  waterings: number;
  liters: number;
  photos: { month: string; heightCm: number; photo: string }[];
  /** Prénom + initiale uniquement */
  sponsors: string[];
  replacedBy: { id: number; code: string } | null;
  replaces: { id: number; code: string } | null;
};

/** Fiche publique d'un arbre. */
export async function getPublicTree(id: number): Promise<PublicTreeDetail | null> {
  const tree = await getTreeState(id);
  if (!tree) return null;

  const [[school], [row], [water], photos, sponsorRows, [next]] = await Promise.all([
    db
      .select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr, active: schema.schools.active })
      .from(schema.schools)
      .where(eq(schema.schools.id, tree.schoolId)),
    db.select({ replacesTreeId: schema.trees.replacesTreeId }).from(schema.trees).where(eq(schema.trees.id, id)),
    db
      .select({
        n: sql<number>`count(*)::int`,
        liters: sql<number>`coalesce(sum(${schema.waterings.liters}), 0)::float`,
      })
      .from(schema.waterings)
      .where(eq(schema.waterings.treeId, id)),
    db
      .select({ month: schema.monthlyPhotos.month, heightCm: schema.monthlyPhotos.heightCm, photo: schema.monthlyPhotos.photo })
      .from(schema.monthlyPhotos)
      .where(eq(schema.monthlyPhotos.treeId, id))
      .orderBy(asc(schema.monthlyPhotos.month)),
    // Seuls le prénom et le nom (pour l'initiale) sont lus — jamais le numéro.
    db
      .select({ firstName: schema.students.firstName, lastName: schema.students.lastName })
      .from(schema.sponsorships)
      .innerJoin(schema.students, eq(schema.students.id, schema.sponsorships.studentId))
      .where(and(activeSponsorshipWhere(id), eq(schema.students.active, true)))
      .orderBy(asc(schema.sponsorships.startsAt)),
    db
      .select({ id: schema.trees.id })
      .from(schema.trees)
      .where(eq(schema.trees.replacesTreeId, id))
      .orderBy(desc(schema.trees.id))
      .limit(1),
  ]);
  if (!school || !school.active) return null;

  return {
    tree,
    school: { id: school.id, nameFr: school.nameFr, nameAr: school.nameAr },
    waterings: water?.n ?? 0,
    liters: Number(water?.liters ?? 0),
    photos,
    sponsors: [...new Set(sponsorRows.map((s) => publicName(s.firstName, s.lastName)))],
    replacedBy: next ? { id: next.id, code: treeCode(next.id) } : null,
    replaces: row?.replacesTreeId ? { id: row.replacesTreeId, code: treeCode(row.replacesTreeId) } : null,
  };
}
