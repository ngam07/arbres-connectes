import { common } from "@/lib/i18n/dict/common";
import { translator, type Lang } from "@/lib/i18n/core";
import type { TreeHealth } from "@/lib/domain/watering";

const STYLE: Record<TreeHealth, { dot: string; ring: string; key: "healthGreen" | "healthOrange" | "healthRed" | "healthDead" }> = {
  green: { dot: "bg-health-green", ring: "bg-health-green/10 text-green-800", key: "healthGreen" },
  orange: { dot: "bg-health-orange", ring: "bg-health-orange/15 text-amber-800", key: "healthOrange" },
  red: { dot: "bg-health-red", ring: "bg-health-red/10 text-red-800", key: "healthRed" },
  dead: { dot: "bg-health-dead", ring: "bg-health-dead/20 text-gray-700", key: "healthDead" },
};

/**
 * Pastille d'état d'un arbre (vert / orange / rouge / mort) — identique partout.
 * La couleur est toujours accompagnée de son libellé (jamais la couleur seule).
 */
export function HealthBadge({ health, lang, label }: { health: TreeHealth; lang: Lang; label?: string }) {
  const s = STYLE[health];
  const t = translator(common, lang);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${s.ring}`}>
      <span className={`size-2 rounded-full ${s.dot}`} aria-hidden />
      {label ?? t(s.key)}
    </span>
  );
}
