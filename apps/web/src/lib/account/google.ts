/**
 * Google sign-in for the website: OpenID Connect implicit flow (`id_token`), identity only (`openid email`), no
 * Gmail scopes. Google redirects back to /app with the token in the URL fragment, which never reaches a server.
 */

export function googleAuthUrl(o: { clientId: string; redirectUri: string; nonce: string; state: string }): string {
  const params = new URLSearchParams({
    client_id: o.clientId,
    response_type: "id_token",
    scope: "openid email",
    redirect_uri: o.redirectUri,
    nonce: o.nonce,
    state: o.state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export type Redirect = { idToken: string } | { error: string } | null;

/** Reads Google's redirect fragment. `null` when the page wasn't opened by a sign-in redirect. */
export function readRedirect(hash: string, expectedState: string | null): Redirect {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (!params.has("id_token") && !params.has("error")) return null;
  if (!expectedState || params.get("state") !== expectedState)
    return { error: "That sign-in didn't start on this page. Please try again." };
  if (params.has("error"))
    return {
      error:
        params.get("error") === "access_denied" ? "Sign-in was cancelled." : "Google sign-in failed. Please try again.",
    };
  return { idToken: params.get("id_token")! };
}
