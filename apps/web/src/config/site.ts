import { brand } from "@fast/shared";

/**
 * Site-wide settings: URLs, SEO defaults, navigation and social links.
 * Product name/tagline come from packages/shared/src/brand.ts.
 */
export const site = {
  ...brand,
  /**
   * Production URL, no trailing slash. Used for canonical URLs, sitemap, OG.
   * Keep DOCS_URL in apps/extension/src/core/presets.ts and the www redirect in
   * apps/web/functions/_middleware.ts in sync with it.
   */
  url: "https://getsendas.com",
  locale: "en_US",
  lang: "en",
  /** Matches --background in global.css; used for browser UI color. */
  themeColor: { light: "#ffffff", dark: "#09090b" },
  author: "The Send As Team",
  /** Social profiles (add once they exist; the footer and JSON-LD skip empty entries). */
  social: {} as { x?: string; github?: string },
  /** Public source repository (MIT). */
  repo: "https://github.com/sagivo/send-as",
  /**
   * Where to get the extension. Set a store URL once its listing is live: the account page's install guide then shows
   * the store button instead of the GitHub (unpacked / temporary add-on) steps. Keep /install in sync.
   */
  extension: {
    chromeStore: null as string | null,
    firefoxStore: "https://addons.mozilla.org/firefox/addon/send-as/" as string | null,
    releases: "https://github.com/sagivo/send-as/releases/latest",
  },
  nav: [
    { label: "Features", href: "/#features" },
    { label: "Docs", href: "/docs" },
    { label: "Guides", href: "/guides" },
    { label: "Pricing", href: "/pricing" },
    { label: "Blog", href: "/blog" },
    { label: "FAQ", href: "/#faq" },
  ],
  footer: [
    {
      title: "Product",
      links: [
        { label: "Get started", href: "/app" },
        { label: "Install", href: "/install" },
        { label: "Features", href: "/#features" },
        { label: "Pricing", href: "/pricing" },
        { label: "FAQ", href: "/#faq" },
        { label: "Source code", href: "https://github.com/sagivo/send-as" },
      ],
    },
    {
      title: "Docs",
      links: [
        { label: "Setup guide", href: "/docs/setup" },
        { label: "SMTP presets", href: "/docs/smtp-presets" },
        { label: "Limits", href: "/docs/limits" },
        { label: "Deploy your relay", href: "/docs/relay" },
        { label: "Privacy model", href: "/docs/privacy-model" },
        { label: "cPanel", href: "/help/cpanel" },
        { label: "GoDaddy", href: "/help/godaddy" },
        { label: "Cloudflare", href: "/help/cloudflare" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Guides", href: "/guides" },
        { label: "Gmail send-as removal 2027", href: "/gmail-send-as-removed-2027" },
        { label: "Blog", href: "/blog" },
        { label: "RSS feed", href: "/rss.xml" },
        { label: "Privacy policy", href: "/privacy" },
        { label: "Terms of use", href: "/terms" },
        { label: "Contact", href: `mailto:${brand.supportEmail}` },
      ],
    },
  ],
  analytics: {
    /** PostHog cloud region: "us" or "eu". The key comes from PUBLIC_POSTHOG_KEY. */
    posthogRegion: "us" as "us" | "eu",
  },
};

export const posthogHosts = (region: "us" | "eu") => ({
  api: `https://${region}.i.posthog.com`,
  assets: `https://${region}-assets.i.posthog.com`,
  ui: `https://${region}.posthog.com`,
});

/** Paths that should never be indexed or listed in the sitemap. */
export const NOINDEX_PATHS = ["/404", "/app"];
