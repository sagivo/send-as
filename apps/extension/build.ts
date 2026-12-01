/**
 * Builds the extension for Chrome (MV3 service worker) and Firefox (MV3 event page).
 *   bun run build            → dist/chrome, dist/firefox
 *   bun run dev              → same, rebuilding on change
 *   bun run package          → also dist/*.zip (+ source zip for AMO review)
 * The output is bundled but NOT minified, so reviewers can read it.
 */
import { $ } from "bun";
import { cp, mkdir, rm, watch, writeFile } from "node:fs/promises";
import sharp from "sharp";
import pkg from "./package.json";
import { manifest, type Target } from "./manifest";

const root = import.meta.dir;
const dist = `${root}/dist`;
const e2e = process.argv.includes("--e2e");
const targets: Target[] = e2e ? ["e2e"] : ["chrome", "firefox"];
const entries = ["background", "content", "popup", "options", "app"] as const;
const iconSource = `${root}/assets/icon.svg`; // copy of apps/web/public/favicon.svg

async function build() {
  // The E2E build is separate and never removes the store builds.
  if (!e2e) await rm(dist, { recursive: true, force: true });
  else await rm(`${dist}/e2e`, { recursive: true, force: true });
  for (const target of targets) {
    const out = `${dist}/${target}`;
    await mkdir(`${out}/icons`, { recursive: true });
    const result = await Bun.build({
      entrypoints: entries.map((name) => `${root}/src/${name}.ts`),
      outdir: out,
      target: "browser",
      format: "iife",
      minify: false,
      sourcemap: "none",
      naming: "[name].js",
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      throw new Error("Build failed");
    }
    await cp(`${root}/src/ui/styles.css`, `${out}/styles.css`);
    for (const page of ["popup.html", "options.html", "app.html"]) await cp(`${root}/src/${page}`, `${out}/${page}`);
    await writeFile(`${out}/manifest.json`, `${JSON.stringify(manifest(target, pkg.version), null, 2)}\n`);
    const svg = await Bun.file(iconSource).arrayBuffer();
    for (const size of [16, 32, 48, 128]) {
      await sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(`${out}/icons/${size}.png`);
    }
  }
  console.log(`Built ${targets.join(" + ")} v${pkg.version} → ${dist}`);
}

async function zipAll() {
  for (const target of targets) {
    const zip = `${dist}/send-as-${target}-${pkg.version}.zip`;
    await $`cd ${dist}/${target} && zip -qr -X ${zip} .`;
    console.log(`Packaged ${zip}`);
  }
  // Mozilla asks for the source of bundled code: ship the extension sources + build notes.
  const source = `${dist}/send-as-source-${pkg.version}.zip`;
  await $`cd ${root}/.. && zip -qr -X ${source} extension -x "extension/node_modules/*" "extension/dist/*"`;
  console.log(`Packaged ${source}`);
}

await build();
if (process.argv.includes("--package")) await zipAll();
if (process.argv.includes("--watch")) {
  console.log("Watching src/ for changes…");
  let timer: ReturnType<typeof setTimeout> | undefined;
  for await (const _ of watch(`${root}/src`, { recursive: true })) {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e)), 150);
  }
}
