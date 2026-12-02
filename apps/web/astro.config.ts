import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, envField, fontProviders } from "astro/config";
import { readdirSync, readFileSync } from "node:fs";
import { NOINDEX_PATHS, posthogHosts, site } from "./src/config/site";

const posthog = posthogHosts(site.analytics.posthogRegion);

// Sitemap <lastmod> for blog URLs, read from each post's frontmatter.
const blogDir = new URL("./src/content/blog/", import.meta.url);
const postDates = new Map<string, Date>(
  readdirSync(blogDir)
    .filter((file) => /\.mdx?$/.test(file))
    .map((file) => {
      const source = readFileSync(new URL(file, blogDir), "utf8");
      const date = (key: string) => source.match(new RegExp(`^${key}:\\s*["']?([^"'\\n]+)`, "m"))?.[1];
      return [`/blog/${file.replace(/\.mdx?$/, "")}`, new Date(date("updatedDate") ?? date("pubDate") ?? 0)];
    }),
);
const latestPost = new Date(Math.max(0, ...[...postDates.values()].map(Number)));

export default defineConfig({
  site: site.url,
  output: "static",
  // Clean URLs: /pricing (not /pricing/) — matches how Cloudflare Pages serves pricing.html.
  trailingSlash: "never",
  build: { format: "file" },
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },

  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !NOINDEX_PATHS.some((path) => new URL(page).pathname.startsWith(path)),
      serialize: (item) => {
        const path = new URL(item.url).pathname;
        const lastmod = path === "/blog" ? latestPost : postDates.get(path);
        if (lastmod?.getTime()) item.lastmod = lastmod.toISOString();
        return item;
      },
    }),
  ],

  // Self-hosted Inter with metric-matched fallbacks (no layout shift). The
  // weight-only variable file is a third smaller than the Fontsource
  // provider's default (which adds an optical-size axis).
  fonts: [
    {
      provider: fontProviders.local(),
      name: "Inter",
      cssVariable: "--font-inter",
      fallbacks: ["ui-sans-serif", "system-ui", "sans-serif"],
      options: {
        variants: [
          {
            src: ["@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"],
            weight: "100 900",
            style: "normal",
          },
        ],
      },
    },
  ],

  env: {
    schema: {
      PUBLIC_POSTHOG_KEY: envField.string({ context: "client", access: "public", optional: true }),
      // The Send As relay (apps/hosted) the account page at /app talks to. Local dev: http://localhost:8790.
      PUBLIC_HOSTED_URL: envField.string({
        context: "client",
        access: "public",
        default: "https://relay.getsendas.com",
      }),
      // Google OAuth client (public by design). /app must be an authorized redirect URI on it.
      PUBLIC_GOOGLE_CLIENT_ID: envField.string({
        context: "client",
        access: "public",
        default: "675791607391-irctok5ddti23g2g7dmcsgcailha25j6.apps.googleusercontent.com",
      }),
    },
  },

  vite: {
    plugins: [tailwindcss()],
    server: {
      // In development the browser talks to Astro only; API calls and PostHog
      // are proxied — mirroring the Pages Functions used in production.
      proxy: {
        "/api": "http://localhost:8787",
        "/ingest/static": {
          target: posthog.assets,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ingest/, ""),
        },
        "/ingest": {
          target: posthog.api,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ingest/, ""),
        },
      },
    },
  },
});
