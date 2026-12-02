import "server-only";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { randomToken } from "@/lib/utils";

const ROOT = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./storage/uploads");
const MAX_INPUT_BYTES = 12 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
/** Formats réellement décodés par sharp que l'on accepte (pas de SVG, TIFF, GIF…) */
const REAL_FORMATS = new Set(["jpeg", "png", "webp", "heif"]);
/** 60 Mpx : couvre les capteurs de téléphone, refuse les bombes de décompression */
const MAX_PIXELS = 60_000_000;

/** Au plus 2 conversions simultanées : protège la mémoire du serveur. */
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < 2) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

/**
 * Enregistre une photo : vérifie le type, compresse (1280 px max, WebP),
 * supprime les métadonnées (position GPS de l'appareil incluse).
 * Retourne le nom de fichier à stocker en base.
 */
export async function savePhoto(file: File, folder: "waterings" | "monthly" | "trees"): Promise<string> {
  if (!file || file.size === 0) throw new Error("photo_missing");
  if (file.size > MAX_INPUT_BYTES) throw new Error("photo_too_large");
  if (file.type && !ALLOWED.has(file.type)) throw new Error("photo_bad_type");

  const input = Buffer.from(await file.arrayBuffer());
  let output: Buffer;
  try {
    // Audit F-05 : on vérifie le VRAI format (pas celui déclaré par le client) et on plafonne
    // la taille décodée (une image de quelques Ko peut se décompresser en 1 Go).
    const meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
    if (!meta.format || !REAL_FORMATS.has(meta.format)) throw new Error("bad_format");
    if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_PIXELS) throw new Error("too_many_pixels");
    await acquire();
    try {
      output = await sharp(input, { failOn: "error", limitInputPixels: MAX_PIXELS })
        .rotate() // respecte l'orientation, puis les métadonnées sont retirées
        .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 70 })
        .toBuffer();
    } finally {
      release();
    }
  } catch {
    throw new Error("photo_bad_type");
  }

  const dir = path.join(ROOT, folder);
  await mkdir(dir, { recursive: true });
  const name = `${folder}/${Date.now()}-${randomToken(9)}.webp`;
  await writeFile(path.join(ROOT, name), output);
  return name;
}

/** Lit une photo stockée (protégé contre les chemins « ../ »). */
export async function readPhoto(name: string): Promise<Buffer | null> {
  if (!/^(waterings|monthly|trees)\/[\w.-]+\.webp$/.test(name)) return null;
  const full = path.join(ROOT, name);
  if (!full.startsWith(ROOT + path.sep)) return null;
  try {
    return await readFile(full);
  } catch {
    return null;
  }
}

/** URL publique d'une photo stockée. */
export function photoUrl(name: string | null | undefined): string | null {
  return name ? `/photos/${name}` : null;
}
