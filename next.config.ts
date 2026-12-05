import type { NextConfig } from "next";

/**
 * Content-Security-Policy (audit F-13). Next.js injecte des scripts en ligne : 'unsafe-inline' reste
 * nécessaire sans nonce. La politique limite tout de même les sources (pas de script externe, pas
 * d'iframe, formulaires vers le site seulement). Fond de carte : tuiles OpenStreetMap.
 */
const dev = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Application entièrement dynamique (sessions, données en temps réel) :
  // pas de mise en cache des composants.
  cacheComponents: false,
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["sharp", "pdfkit", "exceljs", "pg"],
  // Polices lues à l'exécution par les PDF (QR codes, rapport) : à embarquer dans la sortie standalone
  outputFileTracingIncludes: {
    "/api/admin/**": [
      "./node_modules/@fontsource/poppins/files/*.woff",
      "./node_modules/@fontsource/tajawal/files/*.woff",
    ],
  },
  experimental: {
    serverActions: { bodySizeLimit: "12mb" }, // photos
  },
  async headers() {
    return [
      {
        // Le service worker doit toujours être revalidé (mises à jour de la PWA)
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: CSP },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
