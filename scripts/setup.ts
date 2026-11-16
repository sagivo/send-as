#!/usr/bin/env bun
/**
 * One-time local setup:  bun run setup [project-name]
 *
 * - Creates apps/api/.dev.vars with a fresh BETTER_AUTH_SECRET
 * - Creates apps/web/.env
 * - Optionally renames the Cloudflare resources (fast-api, fast-web, fast-db,
 *   fast-storage) to <project-name>-* so each idea gets its own stack
 * - Applies database migrations to the local D1 database
 */
import { $ } from "bun";

const root = `${import.meta.dir}/..`;
const path = (p: string) => `${root}/${p}`;
const step = (msg: string) => console.log(`\x1b[36m›\x1b[0m ${msg}`);

// 1. Rename Cloudflare resources
const name = process.argv[2];
if (name) {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(name)) {
    console.error("Project name must be lowercase letters, numbers and dashes (e.g. my-idea).");
    process.exit(1);
  }
  let changed = false;
  for (const file of ["apps/api/wrangler.jsonc", "apps/web/wrangler.jsonc"]) {
    const config = await Bun.file(path(file)).text();
    const renamed = config
      .replace(/"fast-(api|web|db|storage)"/g, `"${name}-$1"`)
      // Rate-limit namespaces are account-wide: give each project its own.
      .replace(/"namespace_id": "1001"/, `"namespace_id": "${1000 + Math.floor(Math.random() * 1e9)}"`);
    if (renamed !== config) {
      await Bun.write(path(file), renamed);
      changed = true;
    }
  }
  step(
    changed
      ? `Cloudflare resources renamed to ${name}-api, ${name}-web, ${name}-db, ${name}-storage`
      : "Cloudflare resources were already renamed — leaving them alone",
  );
}

// 2. API secrets for local development
const devVars = Bun.file(path("apps/api/.dev.vars"));
if (await devVars.exists()) {
  step("apps/api/.dev.vars already exists — leaving it alone");
} else {
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
  const example = await Bun.file(path("apps/api/.dev.vars.example")).text();
  await Bun.write(devVars, example.replace(/^BETTER_AUTH_SECRET=$/m, `BETTER_AUTH_SECRET=${secret}`));
  step("Created apps/api/.dev.vars with a fresh BETTER_AUTH_SECRET");
}

// 3. Web build-time env
const webEnv = Bun.file(path("apps/web/.env"));
if (!(await webEnv.exists())) {
  await Bun.write(webEnv, Bun.file(path("apps/web/.env.example")));
  step("Created apps/web/.env");
}

// 4. Local database
step("Applying migrations to the local D1 database…");
await $`bun run db:migrate`.cwd(root).quiet();
step("Local database ready");

console.log(`
\x1b[32m✔ Setup complete.\x1b[0m Start everything with:

  bun run dev        → http://localhost:4321

Optional: add Google, Stripe and PostHog keys to apps/api/.dev.vars and
apps/web/.env (see README → Configuration). Emails print to this terminal.
`);
