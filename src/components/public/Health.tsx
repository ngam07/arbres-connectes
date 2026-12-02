import type { TreeHealth } from "@/lib/domain/watering";
import type { HealthCounts } from "@/lib/public-stats";
import { formatNumber, type Lang } from "@/lib/i18n/core";
import { HEALTH_ORDER, healthLabel, type PublicT } from "./i18n";

/** Couleur CSS d'un état (variables de globals.css, identiques partout). */
export const healthVar: Record<TreeHealth, string> = {
  green: "var(--green)",
  orange: "var(--orange)",
  red: "var(--red)",
  dead: "var(--dead)",
};

export function Dot({ health, className = "size-2.5" }: { health: TreeHealth; className?: string }) {
  return <span aria-hidden="true" className={`inline-block shrink-0 rounded-full ${className}`} style={{ background: healthVar[health] }} />;
}

/** Pastille d'état (texte + point coloré : jamais la couleur seule). */
export function StatePill({ health, t }: { health: TreeHealth; t: PublicT }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium text-(--ink) ring-1 ring-(--line)">
      <Dot health={health} className="size-2" />
      {healthLabel(t, health)}
    </span>
  );
}

/** Barre de répartition par état, avec légende chiffrée. */
export function HealthBar({ counts, lang, t, compact = false }: { counts: HealthCounts; lang: Lang; t: PublicT; compact?: boolean }) {
  const total = HEALTH_ORDER.reduce((s, h) => s + counts[h], 0);
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  return (
    <div>
      <div
        className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-(--sand) ${compact ? "h-2" : "h-4"}`}
        role="img"
        aria-label={HEALTH_ORDER.map((h) => `${healthLabel(t, h)} ${formatNumber(counts[h], lang)}`).join(", ")}
      >
        {HEALTH_ORDER.filter((h) => counts[h] > 0).map((h) => (
          <span key={h} style={{ width: `${pct(counts[h])}%`, background: healthVar[h] }} />
        ))}
      </div>
      {!compact && (
        <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {HEALTH_ORDER.map((h) => (
            <li key={h}>
              <p className="flex items-center gap-2 text-sm text-(--muted)">
                <Dot health={h} />
                {healthLabel(t, h)}
              </p>
              <p className="num mt-1 flex items-baseline gap-1.5 ps-[18px]">
                <span className="text-2xl font-semibold">{formatNumber(counts[h], lang)}</span>
                <span className="text-sm text-(--muted)">{formatNumber(pct(counts[h]), lang)} %</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
