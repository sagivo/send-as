import { describe, expect, test } from "bun:test";
import { resetPasswordEmail, verifyEmail, welcomeEmail } from ".";

const url = "https://example.com/api/auth/verify-email?token=abc&callbackURL=%2Fdashboard";

describe("transactional emails", () => {
  test("escape user-controlled names in HTML", () => {
    const { html } = verifyEmail({ name: '<img src=x onerror="alert(1)">', url });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  test("include the action link in both HTML and text parts", () => {
    for (const email of [verifyEmail({ name: "Ada", url }), resetPasswordEmail({ name: "Ada", url })]) {
      expect(email.html).toContain(url);
      expect(email.text).toContain(url);
      expect(email.subject.length).toBeGreaterThan(0);
    }
  });

  test("welcome email links to the dashboard", () => {
    const { html, text } = welcomeEmail({ name: "Ada Lovelace", appUrl: "https://example.com" });
    expect(html).toContain("https://example.com/dashboard");
    expect(text).toContain("https://example.com/dashboard");
    expect(html).toContain("Ada"); // first name only in the greeting
  });
});
