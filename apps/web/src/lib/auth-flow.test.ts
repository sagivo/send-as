import { describe, expect, test } from "bun:test";
import { oauthCallbackURL } from "./auth-flow";

describe("OAuth callback", () => {
  for (const target of [
    "/pricing",
    "/dashboard?welcome=1",
    "/dashboard/billing?upgrade=pro",
    "/blog?tag=a&sort=new#posts",
  ]) {
    test(`preserves the full return target ${target}`, () => {
      const callback = new URL(oauthCallbackURL(target), "https://example.com");
      expect(callback.pathname).toBe("/signin");
      expect(callback.searchParams.get("callback")).toBe("1");
      expect(callback.searchParams.get("next")).toBe(target);
    });
  }

  test("does not carry an external return target into the callback", () => {
    const callback = new URL(oauthCallbackURL("//attacker.invalid"), "https://example.com");
    expect(callback.searchParams.get("next")).toBe("/dashboard");
  });
});
