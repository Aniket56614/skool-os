/**
 * Environment for the tenancy suite and every process it starts. Set before
 * Prisma loads: Prisma reads `.env` on start-up but never overrides a variable
 * that is already set (even to ""), so blanking the provider keys here keeps
 * the real email, WhatsApp/SMS, AI and upload accounts in `.env` out of reach.
 */
export const SAFE_ENV: Record<string, string> = {
  AUTH_SECRET: "tenancy-suite-secret-not-for-production-use",
  CRON_SECRET: "tenancy-suite-cron-secret",
  APP_URL: "http://localhost:3000",
  APP_ENV: "development",
  MESSAGING_PROVIDER: "console",
  TWILIO_ACCOUNT_SID: "",
  TWILIO_AUTH_TOKEN: "",
  TWILIO_WHATSAPP_FROM: "",
  TWILIO_WHATSAPP_CONTENT_SID: "",
  TWILIO_SMS_FROM: "",
  EMAIL_USER: "",
  EMAIL_APP_PASSWORD: "",
  EMAIL_FROM: "",
  GEMINI_API_KEY: "",
  UPLOADTHING_TOKEN: "",
  SEED_SUPER_ADMIN_EMAIL: "owner@platform.test",
  SEED_SUPER_ADMIN_PASSWORD: "Tenancy@12345",
  TZ: "UTC",
};

/** The throwaway database URL, handed from the global setup to the test workers. */
export const DB_URL_FILE = ".tenancy-db-url";
