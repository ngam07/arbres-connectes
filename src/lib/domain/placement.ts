/**
 * Place les arbres d'un collège autour de ses coordonnées GPS (spirale de Vogel).
 * Position stable : elle ne dépend que du rang de l'arbre dans le collège.
 */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function treePosition(
  school: { lat: number; lng: number },
  index: number,
  spacingMeters = 6,
): { lat: number; lng: number } {
  const r = spacingMeters * Math.sqrt(index + 1);
  const theta = (index + 1) * GOLDEN_ANGLE;
  const dLat = (r * Math.cos(theta)) / 111_320;
  const dLng = (r * Math.sin(theta)) / (111_320 * Math.cos((school.lat * Math.PI) / 180));
  return { lat: school.lat + dLat, lng: school.lng + dLng };
}
