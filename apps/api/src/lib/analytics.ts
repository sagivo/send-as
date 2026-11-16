type Env = Pick<CloudflareBindings, "POSTHOG_KEY" | "POSTHOG_HOST">;

/**
 * Minimal server-side PostHog capture (no SDK needed on Workers).
 * Call inside waitUntil so it never delays a response.
 */
export async function capture(
  env: Env,
  event: { distinctId: string; event: string; properties?: Record<string, unknown> },
): Promise<void> {
  if (!env.POSTHOG_KEY) return;
  const res = await fetch(`${env.POSTHOG_HOST}/i/v0/e/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: env.POSTHOG_KEY,
      event: event.event,
      distinct_id: event.distinctId,
      properties: { $lib: "api-worker", ...event.properties },
      timestamp: new Date().toISOString(),
    }),
  });
  if (!res.ok) console.error(`[posthog] ${res.status} ${await res.text()}`);
}

export interface BrowserIdentity {
  distinctId: string;
  /** False while the visitor is anonymous (before posthog-js `identify`). */
  identified: boolean;
  sessionId?: string;
}

/**
 * Reads the visitor's PostHog identity from the first-party cookie posthog-js
 * keeps (`ph_<key>_posthog`). The API shares the site's origin, so the cookie
 * arrives with every /api request — including the Google OAuth callback.
 */
export function getBrowserIdentity(env: Env, headers?: Headers | null): BrowserIdentity | null {
  if (!env.POSTHOG_KEY) return null;
  const prefix = `ph_${env.POSTHOG_KEY}_posthog=`;
  const raw = headers
    ?.get("cookie")
    ?.split(/;\s*/)
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
  if (!raw) return null;
  try {
    const props = JSON.parse(decodeURIComponent(raw));
    if (typeof props?.distinct_id !== "string" || !props.distinct_id) return null;
    return {
      distinctId: props.distinct_id,
      identified: props.$user_state === "identified",
      // [lastActivity, sessionId, sessionStart]
      sessionId: Array.isArray(props.$sesid) && typeof props.$sesid[1] === "string" ? props.$sesid[1] : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Links the visitor's anonymous browser ID to their user ID, so everything
 * they did before signing in (first visit, UTM source, pricing views…) joins
 * their person profile. It's the same `$identify` event posthog-js sends, but
 * done server-side so it can't be skipped by a blocked or slow script.
 */
export async function identify(env: Env, userId: string, headers?: Headers | null): Promise<void> {
  const browser = getBrowserIdentity(env, headers);
  // Already identified (as this user, or as someone else on a shared device —
  // PostHog would refuse to merge two identified people anyway).
  if (!browser || browser.identified || browser.distinctId === userId) return;
  await capture(env, {
    distinctId: userId,
    event: "$identify",
    properties: { $anon_distinct_id: browser.distinctId, $session_id: browser.sessionId },
  });
}
