import { describe, expect, test } from "bun:test";
import { candidateNodeDirs, meetsMinimum } from "./lib/node-dirs";

describe("meetsMinimum", () => {
  test("compares against wrangler's minimum", () => {
    expect(meetsMinimum("22.12.0")).toBe(true);
    expect(meetsMinimum("v26.14.0")).toBe(true);
    expect(meetsMinimum("22.11.9")).toBe(false);
    expect(meetsMinimum("20.18.0")).toBe(false);
    expect(meetsMinimum("garbage")).toBe(false);
  });
});

describe("candidateNodeDirs", () => {
  const listDir = (dir: string) => (dir === "/h/.nvm/versions/node" ? ["v9.0.0", "v26.14.0", "v22.12.0"] : []);

  test("skips Bun's node shim and adds nvm versions newest first", () => {
    const dirs = candidateNodeDirs({
      path: "/private/tmp/bun-node-abc123:/usr/bin",
      delimiter: ":",
      env: {},
      home: "/h",
      listDir,
    });
    expect(dirs).not.toContain("/private/tmp/bun-node-abc123");
    expect(dirs[0]).toBe("/usr/bin");
    expect(dirs.slice(1, 4)).toEqual([
      "/h/.nvm/versions/node/v26.14.0/bin",
      "/h/.nvm/versions/node/v22.12.0/bin",
      "/h/.nvm/versions/node/v9.0.0/bin",
    ]);
    expect(dirs).toContain("/opt/homebrew/bin");
  });

  test("dedupes and honours NVM_BIN", () => {
    const dirs = candidateNodeDirs({
      path: "/opt/homebrew/bin",
      delimiter: ":",
      env: { NVM_BIN: "/x/bin" },
      home: "/h",
      listDir: () => [],
    });
    expect(dirs.filter((d) => d === "/opt/homebrew/bin")).toHaveLength(1);
    expect(dirs[1]).toBe("/x/bin");
  });
});
