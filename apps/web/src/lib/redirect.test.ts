import { describe, expect, test } from "bun:test";
import { safeRedirect } from "./redirect";

describe("safeRedirect", () => {
  test("allows same-origin paths", () => {
    expect(safeRedirect("/dashboard/billing?upgrade=pro")).toBe("/dashboard/billing?upgrade=pro");
    expect(safeRedirect("/blog/post#section")).toBe("/blog/post#section");
  });

  test.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r/evil.com",
    "/\\\\evil.com",
    "javascript:alert(1)",
    "",
    null,
    undefined,
  ])("rejects %p", (next) => {
    expect(safeRedirect(next, "/fallback")).toBe("/fallback");
  });
});
