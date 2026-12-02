import type { TreeHealth } from "@/lib/domain/watering";

/** Données sérialisables passées du serveur à la carte (aucune donnée personnelle). */
export type MapSchool = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  href: string;
  treeCount: string;
  /** Nombre d'arbres par état : anneau coloré autour du repère */
  health: Record<TreeHealth, number>;
};
export type MapTree = { id: number; code: string; schoolId: number; lat: number; lng: number; health: TreeHealth; species: string; href: string };

export type MapLabels = {
  legend: string;
  school: string;
  schoolRing: string;
  openTree: string;
  openSchool: string;
  filter: string;
  allSchools: string;
  health: Record<TreeHealth, string>;
};

export type PublicMapProps = {
  center: { lat: number; lng: number };
  schools: MapSchool[];
  trees: MapTree[];
  labels: MapLabels;
  lang: "fr" | "ar";
  /** Affiche le sélecteur de collège */
  withFilter?: boolean;
  /** Collège sur lequel centrer la carte au départ */
  focusSchoolId?: number;
  /** Carte compacte (accueil) : pas de zoom à la molette */
  compact?: boolean;
  className?: string;
};
