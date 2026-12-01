#!/usr/bin/env bun
/**
 * Link checker for the built website (apps/web/dist).
 *
 *   bun scripts/check-links.ts              internal links, #anchors and assets (used in CI)
 *   bun scripts/check-links.ts --external   also request every external http(s) link
 *
 * Exits 1 on a broken internal link/anchor/asset or an external link that returns 404/410/5xx or can't be
 * reached. External sites that refuse bots (401/403/429/999) are reported as "blocked", not failures.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Glob } from "bun";

const dist = resolve(import.meta.dir, "../apps/web/dist");
if (!existsSync(dist)) throw new Error("apps/web/dist not found. Run `bun run build` first.");
// The site's own origin comes from the site config, so a domain change needs no edit here.
const siteConfig = readFileSync(resolve(import.meta.dir, "../apps/web/src/config/site.ts"), "utf8");
const siteOrigin = process.env.SITE_ORIGIN ?? new URL(/url:\s*"(https?:\/\/[^"]+)"/.exec(siteConfig)![1]!).origin;
// This repository's GitHub URL, from the git remote (the repo has been renamed once already).
const remote = Bun.spawnSync(["git", "config", "--get", "remote.origin.url"], { cwd: resolve(import.meta.dir, "..") })
  .stdout.toString()
  .trim();
const repoMatch = /github\.com[:/]([^/]+\/[^/.]+)/.exec(remote);

const files = [...new Glob("**/*.html").scanSync(dist)];
const idsByFile = new Map<string, Set<string>>();
const pages = new Map<string, string>();
for (const file of files) {
  const html = readFileSync(join(dist, file), "utf8");
  pages.set(file, html);
  idsByFile.set(file, new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!)));
}

/** Map a URL path to the file Cloudflare Pages would serve. */
function fileFor(pathname: string): string | null {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, "");
  const candidates = clean === "" ? ["index.html"] : [clean, `${clean}.html`, join(clean, "index.html")];
  return candidates.find((candidate) => existsSync(join(dist, candidate)) && !candidate.endsWith("/")) ?? null;
}

const problems: string[] = [];
const external = new Map<string, Set<string>>();
let internalCount = 0;

for (const [file, html] of pages) {
  const base = new URL(`/${file.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`, siteOrigin);
  const hrefs = [...html.matchAll(/<(?:a|link|img|script|source)\b[^>]*?\b(?:href|src)="([^"]*)"/g)].map((m) =>
    m[1]!.replace(/&amp;/g, "&"),
  );
  for (const href of hrefs) {
    if (
      !href ||
      href.startsWith("mailto:") ||
      href.startsWith("tel:") ||
      href.startsWith("data:") ||
      href.startsWith("javascript:")
    )
      continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      problems.push(`${file}: invalid URL ${href}`);
      continue;
    }
    if (url.origin !== siteOrigin) {
      if (/^https?:$/.test(url.protocol))
        (
          external.get(url.href.split("#")[0]!) ??
          external.set(url.href.split("#")[0]!, new Set()).get(url.href.split("#")[0]!)!
        ).add(file);
      continue;
    }
    internalCount++;
    const target = fileFor(url.pathname);
    if (!target) {
      problems.push(`${file}: broken internal link ${href} → ${url.pathname}`);
      continue;
    }
    if (url.hash && target.endsWith(".html") && !idsByFile.get(target)?.has(decodeURIComponent(url.hash.slice(1)))) {
      problems.push(`${file}: missing anchor ${href} (no id="${url.hash.slice(1)}" in ${target})`);
    }
  }
}

console.log(
  `Checked ${files.length} pages, ${internalCount} internal links/assets, ${external.size} unique external links.`,
);

if (process.argv.includes("--external")) {
  const blocked: string[] = [];
  const pending: string[] = [];
  // Links to this project's own GitHub repo 404 for everyone while it is private. Remove the
  // exception (or set PUBLISHED=1) once the repo is public, and the same links are checked for real.
  const REPO = repoMatch ? `https://github.com/${repoMatch[1]}` : "https://github.com/none/none";
  const repoPrivate = process.env.PUBLISHED !== "1";
  const queue = [...external.keys()];
  async function worker() {
    for (let url = queue.shift(); url; url = queue.shift()) {
      let status = 0;
      let error = "";
      for (const method of ["HEAD", "GET"]) {
        try {
          const response = await fetch(url, {
            method,
            redirect: "follow",
            signal: AbortSignal.timeout(20_000),
            headers: { "user-agent": "Mozilla/5.0 (compatible; send-as-linkcheck)" },
          });
          status = response.status;
          if (status < 400) break;
        } catch (e) {
          error = (e as Error).message;
          status = 0;
        }
      }
      const where = [...external.get(url)!].slice(0, 2).join(", ");
      if (status >= 200 && status < 400) continue;
      if (repoPrivate && status === 404 && url.startsWith(REPO)) pending.push(url);
      else if ([401, 403, 429, 999].includes(status)) blocked.push(`${status} ${url}`);
      else problems.push(`${status || "ERR"} ${url} ${error} (linked from ${where})`);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  if (pending.length)
    console.log(`\nPending (the repo is private, set PUBLISHED=1 once it is public):\n  ${pending.join("\n  ")}`);
  if (blocked.length) console.log(`\nBlocked by the remote site (not counted as failures):\n  ${blocked.join("\n  ")}`);
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((p) => `  ✗ ${p}`).join("\n")}`);
  process.exit(1);
}
console.log("All links OK");
