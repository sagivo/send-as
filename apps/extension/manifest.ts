export type Target = "chrome" | "firefox" | "e2e";

/**
 * Permissions are deliberately minimal and each is justified in store/permissions.md:
 *  - storage: keep settings and the encrypted secrets in this browser.
 *  - host permission for mail.google.com: the compose-window hook (content script).
 *  - optional host permissions: requested one origin at a time, only for the
 *    sending service the user chooses (the Send As relay, their own relay, Resend, Postmark…).
 *  - optional "identity": Google sign-in for the Send As relay; never requested otherwise.
 * No tabs, no cookies, no webRequest, no <all_urls>, no remote code.
 */
export function manifest(target: Target, version: string) {
  const base = {
    manifest_version: 3,
    name: "Send As",
    version,
    description:
      "Send from your own address in Gmail. Adds a From picker to compose and sends through the Send As relay or your own provider.",
    homepage_url: "https://github.com/sagivo/send-as",
    icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
    permissions: ["storage"],
    host_permissions: ["https://mail.google.com/*"],
    optional_host_permissions: ["https://*/*"],
    // Only requested when the user chooses "Sign in with Google" for the Send As relay.
    optional_permissions: ["identity"],
    content_scripts: [
      { matches: ["https://mail.google.com/*"], js: ["content.js"], run_at: "document_idle", all_frames: false },
    ],
    action: { default_popup: "popup.html", default_title: "Send As" },
    options_ui: { page: "options.html", open_in_tab: true },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
  };
  if (target === "e2e") {
    // TEST BUILD ONLY (never packaged): pre-grants hosts because Chrome's permission prompt can't be
    // clicked in automation. Lets the E2E suite point the extension at local mock servers.
    return {
      ...base,
      name: "Send As (E2E)",
      host_permissions: [...base.host_permissions, "https://*/*", "http://localhost/*"],
      minimum_chrome_version: "116",
      background: { service_worker: "background.js" },
    };
  }
  if (target === "chrome") {
    // Pins the extension ID (bmhjblhhkmgemloicilldhpkdbhpicfh) so Google sign-in has a stable redirect URI
    // (https://<id>.chromiumapp.org/). This is the public key; the private key stays outside the repo.
    return {
      ...base,
      key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAyW/bRpChkvHeBXyMYUdnfqYXw977cP3bDIzM0mfuqMZrxumyVyHDezmmZwpYUf7W8ZP33njwSx1ihdMyjtROS8DAntU50pVfQmiCalk7UO6MLNy6EXHhN3CT+cxBTUYrX2Ii9uUXjnGY0VtEtBhXWEHAT4EPcqIQ7R691E2Ku4ZkiPdMiaPSBFZLXTbXp7mr6g/Nj+tqdw/Zy0H+fLfB9pjLugCxPuok+S98D5LlbNuXHsTgQYZ7WIe9GJeDTwvF1LSYp4gSUhzII4U/hMKi9ADn4wX2oWv27o2956Tr0zQt2Fn6z76fRoTnfKGTSWwDKWyW7g1zwK/wVDn71uHkfwIDAQAB",
      minimum_chrome_version: "116",
      background: { service_worker: "background.js" },
    };
  }
  return {
    ...base,
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        // Permanent once published; change before the first AMO submission if you prefer another.
        id: "send-as@getsendas.com",
        strict_min_version: "128.0",
        // Required by AMO: this extension collects and transmits no data to us.
        data_collection_permissions: { required: ["none"] },
      },
    },
  };
}
