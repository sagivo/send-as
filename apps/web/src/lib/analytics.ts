import { PUBLIC_POSTHOG_KEY } from "astro:env/client";
import type { PostHog } from "posthog-js";
import { posthogHosts, site } from "../config/site";

let client: Promise<PostHog | null> | undefined;

/**
 * Marketing-site analytics only (the browser extension collects nothing).
 * Loads PostHog lazily, and only when PUBLIC_POSTHOG_KEY is set, through the
 * /ingest reverse proxy. Visitors stay anonymous: there are no accounts.
 */
export function initAnalytics(): Promise<PostHog | null> {
  if (client) return client;
  if (!PUBLIC_POSTHOG_KEY) return (client = Promise.resolve(null));
  client = import("posthog-js").then(({ default: posthog }) => {
    posthog.init(PUBLIC_POSTHOG_KEY!, {
      api_host: "/ingest",
      ui_host: posthogHosts(site.analytics.posthogRegion).ui,
      defaults: "2026-08-30",
      person_profiles: "identified_only",
      respect_dnt: true,
    });
    return posthog;
  });
  return client;
}

export async function track(event: string, properties?: Record<string, unknown>) {
  (await initAnalytics())?.capture(event, properties);
}
