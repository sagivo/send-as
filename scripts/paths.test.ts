import { describe, expect, test } from "bun:test";
import { isInside } from "./lib/paths";

describe("isInside (keeps the licence private key out of the repo)", () => {
  const repo = "/home/me/sendas-bridge";
  test("paths inside the repo are caught, however they are written", () => {
    for (const p of [`${repo}/key.jwk`, `${repo}/scripts/../key.jwk`, `${repo}/a/b/c.jwk`, repo])
      expect(isInside(repo, p)).toBe(true);
  });
  test("paths outside are allowed, including look-alike siblings and parents", () => {
    for (const p of [
      "/home/me/secure/key.jwk",
      "/home/me/sendas-bridge-keys/key.jwk",
      "/home/me/key.jwk",
      "/tmp/key.jwk",
      `${repo}/../key.jwk`,
    ]) {
      expect(isInside(repo, p)).toBe(false);
    }
  });
});
