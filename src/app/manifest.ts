import type { MetadataRoute } from "next";

/** Manifeste de l'application des parrains (installable sur l'écran d'accueil). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Arbres Connectés — Mes arbres",
    short_name: "Arbres Connectés",
    description: "Arroser et suivre les arbres de mon collège — سقي ومتابعة أشجار إعداديتي",
    lang: "fr",
    dir: "auto",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7faf7",
    theme_color: "#16a34a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
