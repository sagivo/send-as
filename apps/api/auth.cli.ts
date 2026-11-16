/**
 * Entry point for the Better Auth CLI only (never deployed). After adding a
 * Better Auth plugin, regenerate the Drizzle schema and a migration with:
 *
 *   pnpm auth:generate && pnpm db:generate
 */
import { createAuth } from "./src/auth";

export const auth = createAuth({
  APP_URL: "http://localhost:4321",
  BETTER_AUTH_SECRET: "cli-only-secret-cli-only-secret",
  GOOGLE_CLIENT_ID: "cli",
  GOOGLE_CLIENT_SECRET: "cli",
  STRIPE_SECRET_KEY: "sk_test_cli",
  STRIPE_WEBHOOK_SECRET: "whsec_cli",
  STRIPE_PRICE_PRO: "price_cli",
} as CloudflareBindings);
