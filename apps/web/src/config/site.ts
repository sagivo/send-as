import { brand } from "@fast/shared";

/**
 * Site-wide settings: URLs, SEO defaults, navigation and social links.
 * Product name/tagline come from packages/shared/src/brand.ts.
 */
export const site = {
  ...brand,
  /** Production URL, no trailing slash. Used for canonical URLs, sitemap, OG. */
  url: "https://example.com",
  locale: "en_US",
  lang: "en",
  /** Matches --background in global.css; used for browser UI color. */
  themeColor: { light: "#ffffff", dark: "#09090b" },
  author: "The Acme Team",
  social: {
    x: "https://x.com/acme",
    github: "https://github.com/acme",
  },
  nav: [
    { label: "Features", href: "/#features" },
    { label: "Pricing", href: "/pricing" },
    { label: "Blog", href: "/blog" },
    { label: "FAQ", href: "/#faq" },
  ],
  footer: [
    {
      title: "Product",
      links: [
        { label: "Features", href: "/#features" },
        { label: "Pricing", href: "/pricing" },
        { label: "FAQ", href: "/#faq" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Blog", href: "/blog" },
        { label: "RSS feed", href: "/rss.xml" },
        { label: "Contact", href: `mailto:${brand.supportEmail}` },
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Privacy policy", href: "/privacy" },
        { label: "Terms of service", href: "/terms" },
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
export const NOINDEX_PATHS = ["/dashboard", "/admin", "/forgot-password", "/reset-password", "/404"];
