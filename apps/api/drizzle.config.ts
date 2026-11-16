import { defineConfig } from "drizzle-kit";

// Generates SQL migrations into ./migrations, which Wrangler applies to D1:
//   pnpm db:generate && pnpm db:migrate:local
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations",
});
