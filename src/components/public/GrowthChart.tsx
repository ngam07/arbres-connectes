import { formatNumber, type Lang } from "@/lib/i18n/core";
import { monthLabel } from "./i18n";

/**
 * Courbe de croissance (SVG fait main, rendu serveur).
 * En arabe, le temps s'écoule de droite à gauche : l'axe horizontal est inversé.
 */
export function GrowthChart({ points, lang, unit, label, width = 640, height = 260, className = "" }: {
  points: { month: string; heightCm: number }[];
  lang: Lang;
  unit: string;
  label: string;
  /** Taille du repère : le texte garde ainsi une taille lisible (une variante mobile, une variante large) */
  width?: number;
  height?: number;
  className?: string;
}) {
  const W = width;
  const H = height;
  const pad = { top: 28, bottom: 34, side: 40 };
  const rtl = lang === "ar";

  const heights = points.map((p) => p.heightCm);
  const maxRaw = Math.max(...heights);
  const minRaw = Math.min(...heights);
  // Échelle verticale arrondie à 10 cm, avec un peu d'air
  const yMin = Math.max(0, Math.floor((minRaw - 5) / 10) * 10);
  const yMax = Math.ceil((maxRaw + 5) / 10) * 10;
  const ticks = [yMin, (yMin + yMax) / 2, yMax];

  const innerW = W - pad.side * 2;
  const innerH = H - pad.top - pad.bottom;
  const xAt = (i: number) => {
    const x = pad.side + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    return rtl ? W - x : x;
  };
  const yAt = (v: number) => pad.top + innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;

  const xy = points.map((p, i) => [xAt(i), yAt(p.heightCm)] as const);
  // Courbe lissée (Catmull-Rom → Bézier)
  let d = `M${xy[0][0]},${xy[0][1]}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const p0 = xy[i - 1] ?? xy[i];
    const p1 = xy[i];
    const p2 = xy[i + 1];
    const p3 = xy[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  const base = pad.top + innerH;
  const area = `${d} L${xy[xy.length - 1][0]},${base} L${xy[0][0]},${base} Z`;
  const showEvery = Math.ceil(points.length / Math.max(2, Math.floor(W / 110)));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`h-auto w-full ${className}`} role="img" aria-label={label}>
      <defs>
        <linearGradient id={`growth-fill-${W}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--leaf)" stopOpacity="0.22" />
          <stop offset="1" stopColor="var(--leaf)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.side} x2={W - pad.side} y1={yAt(v)} y2={yAt(v)} stroke="var(--line)" strokeDasharray="3 5" />
          <text x={rtl ? W - pad.side + 8 : pad.side - 8} y={yAt(v) + 4} textAnchor={rtl ? "start" : "end"}
            fontSize="11" fill="var(--muted)">
            {formatNumber(v, lang)}
          </text>
        </g>
      ))}
      <text x={rtl ? W - pad.side + 8 : pad.side - 8} y={12} textAnchor={rtl ? "start" : "end"} fontSize="11" fill="var(--muted)">
        {unit}
      </text>

      <path d={area} fill={`url(#growth-fill-${W})`} />
      <path d={d} fill="none" stroke="var(--leaf)" strokeWidth="2.5" strokeLinecap="round" />

      {xy.map(([x, y], i) => (
        <g key={points[i].month}>
          <circle cx={x} cy={y} r={i === xy.length - 1 ? 5.5 : 3.5} fill="#fff" stroke="var(--leaf)" strokeWidth="2" />
          {i === xy.length - 1 && (
            <text x={x} y={y - 12} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">
              {formatNumber(points[i].heightCm, lang)} {unit}
            </text>
          )}
          {(i % showEvery === 0 || i === xy.length - 1) && (
            <text x={x} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {monthLabel(points[i].month, lang)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
