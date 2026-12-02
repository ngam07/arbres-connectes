/** Charge .env puis isole les photos des tests (à importer EN PREMIER). */
import "dotenv/config";

process.env.UPLOAD_DIR = process.env.TEST_UPLOAD_DIR ?? "/tmp/ac-test-uploads";

export const isPwaTestDb = /\/arbres_pwa(\?|$)/.test(process.env.DATABASE_URL ?? "");
