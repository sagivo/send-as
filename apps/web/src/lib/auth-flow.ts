import { safeRedirect } from "./redirect";

/**
 * Where to go after signing in/up:
 *   ?plan=pro  → straight to checkout   ?next=/path → back where they were
 */
export function getRedirectTarget({ newUser = false } = {}): string {
  const params = new URLSearchParams(window.location.search);
  const plan = params.get("plan");
  if (plan && /^[a-z0-9-]+$/.test(plan)) return `/dashboard/billing?upgrade=${plan}`;
  return safeRedirect(params.get("next"), newUser ? "/dashboard?welcome=1" : "/dashboard");
}

/** Verify the OAuth session and persist the header hint before continuing. */
export function oauthCallbackURL(target: string): string {
  const query = new URLSearchParams({ callback: "1", next: safeRedirect(target) });
  return `/signin?${query}`;
}

/** Friendly copy for errors Better Auth passes back via ?error= after OAuth. */
export function oauthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  const messages: Record<string, string> = {
    access_denied: "Google sign-in was cancelled.",
    account_not_linked:
      "This email is already registered. Sign in with your password, then connect Google in Settings.",
    unable_to_link_account: "We couldn't link your Google account. Please try again.",
    email_not_found: "Your Google account didn't share an email address.",
    invalid_token: "That link is invalid or has expired. Please request a new one.",
  };
  return messages[code.toLowerCase()] ?? "Sign-in failed. Please try again.";
}
