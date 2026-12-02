import { formatNumber, type Lang } from "@/lib/i18n/core";
import type { Indicators } from "@/lib/public-stats";
import { co2Value, type PublicT } from "./i18n";
import { IconCan, IconCo2, IconDrop, IconGrowth, IconHeartLeaf, IconSapling, IconTree, IconClock } from "./Icons";

type KpiProps = {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit?: string;
  note?: string;
  /** Mise en avant (fond vert profond) — une seule par rangée */
  featured?: boolean;
  className?: string;
};

/** Carte d'indicateur : pictogramme fin, gros chiffre, petite unité. */
export function Kpi({ icon, label, value, unit, note, featured, className = "" }: KpiProps) {
  return (
    <div
      className={`relative flex flex-col overflow-hidden rounded-[28px] p-5 sm:p-6 ${
        featured ? "bg-(--leaf-deep) text-white" : "border border-(--line) bg-white"
      } ${className}`}
    >
      <span
        className={`grid size-10 place-items-center rounded-full ${
          featured ? "bg-white/12 text-white" : "bg-(--leaf-soft) text-(--leaf-deep)"
        }`}
      >
        {icon}
      </span>
      {/* Grand arbre en filigrane dans la carte mise en avant */}
      {featured && <IconTree className="pointer-events-none absolute -bottom-10 -end-8 size-56 text-white/[0.07] sm:size-72" />}
      <p className={`text-sm ${featured ? "mt-8 text-white/75 lg:mt-auto" : "mt-5 text-(--muted)"}`}>{label}</p>
      {/* dir="ltr" : « +18,7 » reste lisible dans une page en arabe */}
      <p className="num mt-1 flex items-baseline gap-1.5">
        <span dir="ltr" className={`font-semibold leading-none ${featured ? "text-6xl sm:text-7xl lg:text-8xl" : "text-[2.1rem] sm:text-5xl"}`}>{value}</span>
        {unit && <span className={`text-base font-medium ${featured ? "text-white/70" : "text-(--muted)"}`}>{unit}</span>}
      </p>
      {note && <p className={`relative mt-auto max-w-sm pt-4 text-xs leading-relaxed ${featured ? "text-white/65 lg:mt-4" : "text-(--muted)"}`}>{note}</p>}
    </div>
  );
}

/**
 * Rangée complète des indicateurs (accueil et page collège).
 * Le CO₂, résultat climat du projet, est mis en avant. `last` complète la rangée
 * (nombre de collèges sur l'accueil, rang au classement sur une page collège).
 */
export function KpiGrid({ ind, lang, t, last }: { ind: Indicators; lang: Lang; t: PublicT; last: React.ReactNode }) {
  const co2 = co2Value(ind.co2Kg, lang, t);
  const n = (v: number, d = 0) => formatNumber(v, lang, d);
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <Kpi featured className="col-span-2 lg:row-span-2" icon={<IconCo2 />} label={t("kpiCo2")}
        value={co2.value} unit={co2.unit} note={t("kpiCo2Note")} />
      <Kpi icon={<IconSapling />} label={t("kpiPlanted")} value={n(ind.planted)} />
      <Kpi icon={<IconTree />} label={t("kpiAlive")} value={n(ind.alive)} />
      <Kpi icon={<IconHeartLeaf />} label={t("kpiSurvival")} value={n(ind.survivalPct)} unit={t("unitPct")} />
      <Kpi icon={<IconGrowth />} label={t("kpiGrowth")} value={`+${n(ind.growthCm, 1)}`} unit={t("unitCm")} />
      <Kpi icon={<IconDrop />} label={t("kpiWaterings")} value={n(ind.waterings)} />
      <Kpi icon={<IconCan />} label={t("kpiLiters")} value={n(ind.liters)} unit={t("unitL")} />
      <Kpi icon={<IconClock />} label={t("kpiOnTime")} value={n(ind.onTimePct)} unit={t("unitPct")} />
      {last}
    </div>
  );
}
