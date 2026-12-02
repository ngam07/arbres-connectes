import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Application entièrement dynamique (sessions, données en temps réel) :
  // pas de mise en cache des composants.
  cacheComponents: false,
  output: "standalone",
  serverExternalPackages: ["sharp", "pdfkit", "exceljs", "pg"],
  experimental: {
    serverActions: { bodySizeLimit: "12mb" }, // photos
  },
  async headers() {
    return [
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
