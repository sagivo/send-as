/** Wrangler's `engines.node`. */
export const MIN_NODE = [22, 12, 0] as const;

export function meetsMinimum(version: string, min: readonly number[] = MIN_NODE): boolean {
  const parts = version.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < min.length; i++) {
    const part = parts[i] ?? 0;
    if (Number.isNaN(part)) return false;
    if (part !== min[i]) return part > min[i]!;
  }
  return true;
}

/** Newest first: "v26.1.0" before "v22.12.0" before "v9.0.0". */
function byVersionDesc(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pb[i] ?? 0) !== (pa[i] ?? 0)) return (pb[i] ?? 0) - (pa[i] ?? 0);
  return 0;
}

/**
 * Directories that may hold a real `node` binary, most preferred first: PATH as it is
 * (minus Bun's temporary `bun-node-*` shim), then nvm, volta, fnm and Homebrew. Pure,
 * so it's testable; the caller checks each one actually runs Node.
 */
export function candidateNodeDirs(opts: {
  path: string;
  delimiter: string;
  env: Record<string, string | undefined>;
  home: string;
  listDir: (dir: string) => string[];
}): string[] {
  const { path, delimiter, env, home, listDir } = opts;
  const dirs = path.split(delimiter).filter((d) => d && !/[\\/]bun-node-[^\\/]*$/.test(d));
  if (env.NVM_BIN) dirs.push(env.NVM_BIN);
  const nvm = `${env.NVM_DIR ?? `${home}/.nvm`}/versions/node`;
  for (const v of listDir(nvm).sort(byVersionDesc)) dirs.push(`${nvm}/${v}/bin`);
  dirs.push(`${env.VOLTA_HOME ?? `${home}/.volta`}/bin`);
  const fnm = `${env.FNM_DIR ?? `${home}/.local/share/fnm`}/node-versions`;
  for (const v of listDir(fnm).sort(byVersionDesc)) dirs.push(`${fnm}/${v}/installation/bin`);
  dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  return [...new Set(dirs)];
}
