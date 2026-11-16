import { PUBLIC_POSTHOG_KEY } from "astro:env/client";
import type { PostHog } from "posthog-js";
import { posthogHosts, site } from "../config/site";

let client: Promise<PostHog | null> | undefined;

/**
 * Loads PostHog lazily (after the page is interactive) through the /ingest
 * reverse proxy, which keeps ad blockers from dropping events.
 *
 * Identity: visitors are tracked anonymously from their first pageview. When
 * they sign up or sign in, the API Worker reads PostHog's first-party cookie
 * and links that anonymous ID to their user ID (apps/api/src/lib/analytics.ts),
 * so their pre-signup journey joins their person profile.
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

/**
 * Switches this browser to the user's ID (the API already merged the anonymous
 * history at sign-in) and sets person properties plus first-touch UTM/referrer.
 */
export async function identify(userId: string, properties?: Record<string, unknown>) {
  (await initAnalytics())?.identify(userId, properties);
}

/** On sign-out: start a fresh anonymous ID so the next visitor isn't merged into this user. */
export async function resetAnalytics() {
  (await initAnalytics())?.reset();
}
