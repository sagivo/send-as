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
      optional_permissions: ["identity"],
      minimum_chrome_version: "116",
      background: { service_worker: "background.js" },
    };
  }
  if (target === "chrome") {
    // Pins the extension ID to the Chrome Web Store item's (aoebdakejammknkgmjacpcbhphfgcdop) so Google sign-in has a stable redirect URI
    // (https://<id>.chromiumapp.org/). This is the store item's public key; the Web Store holds the private key.
    return {
      ...base,
      // Requested only when the user chooses "Sign in with Google" for the Send As relay.
      optional_permissions: ["identity"],
      key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAnoTsiLjQEAJz2K2sG32S1ZbArR4nWejoggbqpYpkoi9V0/sGb3a99+ZFwdSHQ/zQskhA8BJTDOpdKNigYRWDQS8DeMrIR5bOJCWm6Ng47Ii5T8zPcCXNKeGz80WGBtlSmFUTU6KFUcUxx4GIPpHWLDUjI/8EMzgdbAAdfHFtTBdvue8+EZMtDNAG2HLjy5ZaXmOsqFvD3Z3qiIaLAbnipPTYiBxxe1aiTihO0axTjcP6Ds6So56OEWEovgp/ZE9gM9P+x0v0IxdVm1TW38eHm1bpY5vKrJ1DiyRnktwojfEW3cKCzaDtTpz8tLbbGwHQmLYughDbKT4nC8TUABMy+wIDAQAB",
      minimum_chrome_version: "116",
      background: { service_worker: "background.js" },
    };
  }
  return {
    ...base,
    // Firefox's WebExtensions schema does not allow "identity" in optional_permissions (or permissions.request);
    // declaring it here shows no install prompt and it is still only invoked when the user clicks "Sign in with Google".
    permissions: [...base.permissions, "identity"],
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
