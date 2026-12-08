import { describe, expect, test } from "bun:test";
import { manifest } from "../manifest";

describe("manifest permissions", () => {
  for (const target of ["chrome", "firefox"] as const) {
    test(`${target}: minimal permissions, no broad access, no remote code`, () => {
      const m = manifest(target, "1.2.3") as any;
      expect(m.host_permissions).toEqual(["https://mail.google.com/*"]);
      // Broad hosts are optional and requested one origin at a time.
      expect(m.optional_host_permissions).toEqual(["https://*/*"]);
      if (target === "chrome") {
        expect(m.permissions).toEqual(["storage"]);
        // Google sign-in (Send As relay only) is optional on Chrome.
        expect(m.optional_permissions).toEqual(["identity"]);
      } else {
        // Firefox rejects "identity" in optional_permissions and permissions.request, so it lives in permissions.
        expect(m.permissions).toEqual(["storage", "identity"]);
        expect(m.optional_permissions).toBeUndefined();
      }
      expect(JSON.stringify(m)).not.toContain("<all_urls>");
      expect(m.content_scripts[0]!.matches).toEqual(["https://mail.google.com/*"]);
      expect(m.content_security_policy.extension_pages).toBe("script-src 'self'; object-src 'self'");
      expect(m.version).toBe("1.2.3");
    });
  }
  test("chrome uses a service worker; firefox an event page with a gecko id and no-data declaration", () => {
    expect(manifest("chrome", "1.0.0").background).toEqual({ service_worker: "background.js" });
    const firefox = manifest("firefox", "1.0.0") as any;
    expect(firefox.background).toEqual({ scripts: ["background.js"] });
    expect(firefox.browser_specific_settings.gecko.data_collection_permissions).toEqual({ required: ["none"] });
  });
});

describe("e2e build", () => {
  test("is a clearly named test build and never changes the shipped manifests", () => {
    const e2e = manifest("e2e", "1.0.0");
    expect(e2e.name).toContain("E2E");
    expect(e2e.host_permissions).toContain("https://*/*");
    expect(manifest("chrome", "1.0.0").host_permissions).toEqual(["https://mail.google.com/*"]);
    expect(manifest("firefox", "1.0.0").host_permissions).toEqual(["https://mail.google.com/*"]);
  });
});
