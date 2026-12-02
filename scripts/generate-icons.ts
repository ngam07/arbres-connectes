/**
 * Génère les icônes de la PWA (dessin générique de feuille, aucun logo).
 *   npx tsx scripts/generate-icons.ts
 */
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { leafSvgInner } from "../src/components/app/LeafMark";

const svg = (maskable: boolean) => {
  // Icône « maskable » : fond plein et dessin réduit dans la zone sûre (80 %).
  const scale = maskable ? 0.7 : 0.92;
  const off = (512 - 512 * scale) / 2;
  const bg = maskable ? `<rect width="512" height="512" fill="#16a34a"/>` : `<circle cx="256" cy="256" r="256" fill="#16a34a"/>`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}` +
      `<g transform="translate(${off} ${off}) scale(${scale})">${leafSvgInner()}</g></svg>`,
  );
};

async function main() {
  await mkdir("public/icons", { recursive: true });
  await sharp(svg(false)).resize(192, 192).png().toFile("public/icons/icon-192.png");
  await sharp(svg(false)).resize(512, 512).png().toFile("public/icons/icon-512.png");
  await sharp(svg(true)).resize(512, 512).png().toFile("public/icons/icon-maskable-512.png");
  console.log("Icônes générées dans public/icons/");
}

main();
