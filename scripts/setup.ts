#!/usr/bin/env bun
/**
 * One-time local setup:  bun run setup
 *
 * - Creates apps/web/.env (build-time env for the website)
 * - Creates apps/relay/.dev.vars with a fresh RELAY_SECRET (for `wrangler dev`)
 * - Builds the browser extension into apps/extension/dist/{chrome,firefox}
 *
 * There is no backend or database to set up: the product runs in the browser
 * and (optionally) in a relay Worker the user deploys to their own account.
 */
import { $ } from "bun";

const root = `${import.meta.dir}/..`;
const path = (p: string) => `${root}/${p}`;
const step = (msg: string) => console.log(`\x1b[36m›\x1b[0m ${msg}`);

const webEnv = Bun.file(path("apps/web/.env"));
if (await webEnv.exists()) step("apps/web/.env already exists — leaving it alone");
else {
  await Bun.write(webEnv, Bun.file(path("apps/web/.env.example")));
  step("Created apps/web/.env");
}

const devVars = Bun.file(path("apps/relay/.dev.vars"));
if (await devVars.exists()) step("apps/relay/.dev.vars already exists — leaving it alone");
else {
  const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
  const example = await Bun.file(path("apps/relay/.dev.vars.example")).text();
  await Bun.write(devVars, example.replace(/^RELAY_SECRET=$/m, `RELAY_SECRET=${secret}`));
  step("Created apps/relay/.dev.vars with a fresh RELAY_SECRET (add your SMTP settings to use it)");
}

step("Building the extension…");
await $`bun --filter @fast/extension build`.cwd(root).quiet();

console.log(`
\x1b[32m✔ Setup complete.\x1b[0m

  bun run dev            website on http://localhost:4321, relay on :8788, extension rebuilds on change
  Load the extension:    chrome://extensions → Developer mode → Load unpacked → apps/extension/dist/chrome
                         (Firefox: about:debugging → This Firefox → Load Temporary Add-on → dist/firefox/manifest.json)
`);
