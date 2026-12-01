import { GOOGLE_CLIENT_ID, HOSTED_URL } from "./presets";

/**
 * Google sign-in for the Send As relay only (identity, no Gmail scopes: `openid email`).
 * Uses the browser's own web-auth flow, so no cookies or passwords pass through this extension.
 * Returns the relay's session token, which the caller keeps in the vault.
 */
export async function signInWithGoogle(): Promise<{ token: string; email: string }> {
  const nonce = crypto.randomUUID();
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    response_type: "id_token",
    scope: "openid email",
    redirect_uri: chrome.identity.getRedirectURL(),
    nonce,
    prompt: "select_account",
  });
  const redirect = await chrome.identity.launchWebAuthFlow({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
    interactive: true,
  });
  const idToken = new URLSearchParams(new URL(redirect ?? "").hash.slice(1)).get("id_token");
  if (!idToken) throw new Error("Google sign-in didn't complete.");
  const response = await fetch(`${new URL(HOSTED_URL).origin}/auth/google`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken, nonce }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const body = (await response.json().catch(() => null)) as { token?: string; email?: string; message?: string } | null;
  if (!response.ok || !body?.token || !body.email)
    throw new Error(body?.message ?? "The Send As relay couldn't verify your Google sign-in.");
  return { token: body.token, email: body.email };
}
