/** Courbe de hauteur très simple (SVG, sans bibliothèque). Les mois vont de gauche à droite (sens de lecture forcé LTR). */
export function GrowthChart({ points, unit }: { points: { month: string; heightCm: number }[]; unit: string }) {
  const W = 320;
  const H = 140;
  const P = 28;
  const max = Math.max(...points.map((p) => p.heightCm));
  const min = Math.min(0, ...points.map((p) => p.heightCm));
  const span = Math.max(max - min, 1);
  const x = (i: number) => (points.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (points.length - 1));
  const y = (v: number) => H - P - ((v - min) * (H - 2 * P)) / span;
  const line = points.map((p, i) => `${x(i)},${y(p.heightCm)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" direction="ltr" role="img" aria-label={`${max} ${unit}`}>
      <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#d1d5db" />
      <polyline points={line} fill="none" stroke="#16a34a" strokeWidth="3" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.month}>
          <circle cx={x(i)} cy={y(p.heightCm)} r="4" fill="#16a34a" />
          <text x={x(i)} y={y(p.heightCm) - 8} textAnchor="middle" fontSize="11" fill="#14281d">
            {Math.round(p.heightCm)}
          </text>
          <text x={x(i)} y={H - 10} textAnchor="middle" fontSize="10" fill="#6b7280">
            {`${p.month.slice(5)}/${p.month.slice(2, 4)}`}
          </text>
        </g>
      ))}
    </svg>
  );
}
