import type { NextConfig } from "next";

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
