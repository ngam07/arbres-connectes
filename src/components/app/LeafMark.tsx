/** Pictogramme générique (feuille) — même dessin que les icônes de l'application. Aucun logo. */
export const LEAF_PATH = "M256 72C160 144 112 222 112 300c0 78 62 140 144 146 82-6 144-68 144-146 0-78-48-156-144-228z";
export const VEIN_PATH = "M256 446V200M256 330l-62-56M256 290l58-52";

/** SVG complet (fond vert, feuille blanche, nervures vertes) réutilisé pour les icônes. */
export function leafSvgInner() {
  return (
    `<path d="${LEAF_PATH}" fill="#fff"/>` +
    `<path d="${VEIN_PATH}" fill="none" stroke="#16a34a" stroke-width="22" stroke-linecap="round"/>`
  );
}

export function LeafMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden="true" className={className}>
      <circle cx="256" cy="256" r="256" fill="#16a34a" />
      <path d={LEAF_PATH} fill="#ffffff" />
      <path d={VEIN_PATH} fill="none" stroke="#16a34a" strokeWidth="22" strokeLinecap="round" />
    </svg>
  );
}
