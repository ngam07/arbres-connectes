/**
 * Courbe de croissance (hauteur mesurée par mois), en SVG fait main, sans dépendance.
 * Une seule série : pas de légende, le titre de la carte la nomme. Infobulle native (<title>) sur chaque point.
 */
import type { Lang } from "@/lib/i18n/core";

type Point = { month: string; heightCm: number };

const W = 640;
const H = 220;
const PAD = { top: 16, end: 16, bottom: 30, start: 44 };

function monthLabel(month: string, lang: Lang) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-MR" : "fr-FR", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
    numberingSystem: "latn",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Graduations « rondes » de 0 jusqu'au-delà du maximum. */
function ticks(max: number): number[] {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v * 100) / 100);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

export function CoreGrowthChart({ points, lang, ariaLabel, unit }: { points: Point[]; lang: Lang; ariaLabel: string; unit: string }) {
  const data = [...points].sort((a, b) => a.month.localeCompare(b.month));
  const max = Math.max(...data.map((d) => d.heightCm), 10);
  const yTicks = ticks(max);
  const yMax = yTicks[yTicks.length - 1];
  const iw = W - PAD.start - PAD.end;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.start + (data.length === 1 ? iw / 2 : (i * iw) / (data.length - 1));
  const y = (v: number) => PAD.top + ih - (v / yMax) * ih;
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.heightCm).toFixed(1)}`).join(" ");
  const area = data.length > 1 ? `${path} L${x(data.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z` : "";
  // Évite les étiquettes de mois qui se chevauchent quand il y a beaucoup de mois
  const every = Math.ceil(data.length / 8);
  const last = data[data.length - 1];

  return (
    // L'axe du temps reste de gauche à droite, y compris en arabe (convention des graphiques).
    <div dir="ltr">
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel}>
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={PAD.start} x2={W - PAD.end} y1={y(v)} y2={y(v)} stroke="#e5e7eb" strokeWidth={1} />
          <text x={PAD.start - 8} y={y(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="#6b7280">
            {v}
          </text>
        </g>
      ))}
      {data.map((d, i) =>
        i % every === 0 || i === data.length - 1 ? (
          <text key={d.month} x={x(i)} y={H - 8} fontSize={11} fill="#6b7280"
            textAnchor={data.length === 1 ? "middle" : i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"}>
            {monthLabel(d.month, lang)}
          </text>
        ) : null,
      )}
      {area && <path d={area} fill="#16a34a" opacity={0.08} />}
      {data.length > 1 && <path d={path} fill="none" stroke="#16a34a" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
      {data.map((d, i) => (
        <g key={d.month}>
          {/* Zone de survol plus large que le point */}
          <circle cx={x(i)} cy={y(d.heightCm)} r={12} fill="transparent">
            <title>{`${monthLabel(d.month, lang)} · ${d.heightCm} ${unit}`}</title>
          </circle>
          <circle cx={x(i)} cy={y(d.heightCm)} r={4.5} fill="#16a34a" stroke="#ffffff" strokeWidth={2} pointerEvents="none" />
        </g>
      ))}
      {last && (
        <text x={x(data.length - 1)} y={y(last.heightCm) - 10} textAnchor={data.length === 1 ? "middle" : "end"} fontSize={12} fontWeight={600} fill="#14281d">
          {`${last.heightCm} ${unit}`}
        </text>
      )}
    </svg>
    </div>
  );
}
