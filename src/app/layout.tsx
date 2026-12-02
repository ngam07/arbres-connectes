import type { Metadata, Viewport } from "next";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "@fontsource/tajawal/400.css";
import "@fontsource/tajawal/500.css";
import "@fontsource/tajawal/700.css";
import "./globals.css";
import { getLang } from "@/lib/i18n/server";
import { dirOf } from "@/lib/i18n/core";

export const metadata: Metadata = {
  title: { default: "Arbres Connectés", template: "%s · Arbres Connectés" },
  description: "Suivi des arbres plantés dans les collèges de Nouakchott — الأشجار المتصلة",
};

export const viewport: Viewport = {
  themeColor: "#16a34a",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dirOf(lang)}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
