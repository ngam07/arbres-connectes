import { requireStudent } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { app } from "@/lib/i18n/dict/app";
import { QrScanner } from "@/components/app/QrScanner";

export const metadata = { title: "Scanner" };

/** Scanner intégré (sinon, l'appareil photo du téléphone ouvre aussi /t/<jeton>). */
export default async function ScanPage() {
  await requireStudent();
  const { t, lang } = await getT(app);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t("scanTitle")}</h1>
      <QrScanner lang={lang} appUrl={process.env.APP_URL ?? ""} />
    </div>
  );
}
