#!/usr/bin/env bun
/**
 * bun run dev: website :4321, relay :8788, licence :8789, hosted :8790, extension watcher.
 *
 * Wrangler must run on real Node. When `node` isn't on PATH (nvm loaded only in
 * interactive shells, an IDE task runner…), `bun run` silently substitutes Bun for
 * `node`, and `wrangler dev` then answers every request with a 503, so the website
 * shows "Couldn't reach Send As". This finds a real Node (PATH, then nvm/volta/fnm/
 * Homebrew), puts it first on PATH and starts every app's dev script.
 */
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { candidateNodeDirs, MIN_NODE, meetsMinimum } from "./lib/node-dirs";

const root = join(import.meta.dir, "..");

/** The Node version at `dir/node`, or null if it's missing or is Bun posing as Node. */
function nodeVersion(dir: string): string | null {
  const bin = join(dir, process.platform === "win32" ? "node.exe" : "node");
  try {
    const out = Bun.spawnSync([bin, "-p", "process.versions.bun ? '' : process.versions.node"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const version = out.success ? out.stdout.toString().trim() : "";
    return version || null;
  } catch {
    return null;
  }
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

const home = homedir();
const dirs = candidateNodeDirs({ path: process.env.PATH ?? "", delimiter, env: process.env, home, listDir });
const found = dirs
  .map((dir) => ({ dir, version: nodeVersion(dir) }))
  .find((c): c is { dir: string; version: string } => !!c.version && meetsMinimum(c.version));

if (!found) {
  console.error(
    `\x1b[31m✘ Node.js ${MIN_NODE.join(".")}+ not found.\x1b[0m Wrangler (relay, licence, hosted) must run on Node, not Bun.\n` +
      `  Install it (e.g. \`nvm install --lts\`) or put it on PATH, then run \`bun run dev\` again.`,
  );
  process.exit(1);
}

const PATH = [found.dir, process.env.PATH ?? ""].filter(Boolean).join(delimiter);
console.log(`\x1b[36m›\x1b[0m Wrangler runs on Node ${found.version} (${found.dir})`);

const child = Bun.spawn(["bun", "--filter", "./apps/*", "dev"], {
  cwd: root,
  env: { ...process.env, PATH },
  stdio: ["inherit", "inherit", "inherit"],
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
process.exit(await child.exited);
