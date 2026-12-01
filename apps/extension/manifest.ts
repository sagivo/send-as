export type Target = "chrome" | "firefox";

/**
 * Permissions are deliberately minimal and each is justified in store/permissions.md:
 *  - storage: keep settings and the encrypted secrets in this browser.
 *  - host permission for mail.google.com: the compose-window hook (content script).
 *  - optional host permissions: requested one origin at a time, only for the
 *    sending service the user chooses (their own relay, Resend, Postmark…).
 * No tabs, no cookies, no webRequest, no <all_urls>, no remote code.
 */
export function manifest(target: Target, version: string) {
  const base = {
    manifest_version: 3,
    name: "SendAs Bridge",
    version,
    description:
      "Send from your own address in Gmail. Adds a From picker to compose and sends through your own provider. Nothing goes through us.",
    homepage_url: "https://github.com/sagivo/sendas-bridge",
    icons: { 16: "icons/16.png", 32: "icons/32.png", 48: "icons/48.png", 128: "icons/128.png" },
    permissions: ["storage"],
    host_permissions: ["https://mail.google.com/*"],
    optional_host_permissions: ["https://*/*"],
    content_scripts: [
      { matches: ["https://mail.google.com/*"], js: ["content.js"], run_at: "document_idle", all_frames: false },
    ],
    action: { default_popup: "popup.html", default_title: "SendAs Bridge" },
    options_ui: { page: "options.html", open_in_tab: true },
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
  };
  if (target === "chrome") {
    return { ...base, minimum_chrome_version: "116", background: { service_worker: "background.js" } };
  }
  return {
    ...base,
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        // Permanent once published; change before the first AMO submission if you prefer another.
        id: "sendas-bridge@sagivo.github.io",
        strict_min_version: "128.0",
        // Required by AMO: this extension collects and transmits no data to us.
        data_collection_permissions: { required: ["none"] },
      },
    },
  };
}
