import { relative, resolve, isAbsolute } from "node:path";

/** True when `target` is `dir` itself or anywhere below it (after resolving `..` and relative paths). */
export function isInside(dir: string, target: string): boolean {
  const rel = relative(resolve(dir), resolve(target));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}
