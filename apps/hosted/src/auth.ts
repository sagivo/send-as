const enc = new TextEncoder();
const b64u = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64u = (text: string) => {
  const s = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

export const SESSION_DAYS = 30;

export interface Session {
  sub: string;
  email: string;
  exp: number;
}

const hmacKey = (secret: string, usage: ("sign" | "verify")[]) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);

/** A signed, stateless session token: base64url(payload).base64url(hmac). */
export async function issueSession(secret: string, sub: string, email: string, nowSeconds: number): Promise<string> {
  const payload = b64u(
    enc.encode(JSON.stringify({ sub, email, exp: nowSeconds + SESSION_DAYS * 86_400 } satisfies Session)),
  );
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret, ["sign"]), enc.encode(payload));
  return `${payload}.${b64u(new Uint8Array(mac))}`;
}

export async function readSession(secret: string, token: string, nowSeconds: number): Promise<Session | null> {
  const [payload, mac] = token.split(".");
  if (!payload || !mac || !secret) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret, ["verify"]), unb64u(mac), enc.encode(payload));
    if (!ok) return null;
    const session = JSON.parse(new TextDecoder().decode(unb64u(payload))) as Session;
    return session.exp > nowSeconds && session.sub && session.email ? session : null;
  } catch {
    return null;
  }
}

export interface Jwks {
  keys: (JsonWebKey & { kid?: string })[];
}

/**
 * Verifies a Google ID token (RS256) and returns the identity. Checks signature, issuer,
 * audience (our client id), expiry, a verified email, and the nonce the extension generated.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  { clientId, nonce, jwks, nowSeconds }: { clientId: string; nonce: string; jwks: Jwks; nowSeconds: number },
): Promise<{ sub: string; email: string } | null> {
  const [h, p, s] = idToken.split(".");
  if (!h || !p || !s) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(unb64u(h))) as { alg?: string; kid?: string };
    if (header.alg !== "RS256") return null;
    const jwk = jwks.keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
      "verify",
    ]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64u(s), enc.encode(`${h}.${p}`)))) return null;
    const claims = JSON.parse(new TextDecoder().decode(unb64u(p))) as {
      iss?: string;
      aud?: string;
      exp?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      nonce?: string;
    };
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") return null;
    if (claims.aud !== clientId || !clientId) return null;
    if (!claims.exp || claims.exp < nowSeconds) return null;
    if (!claims.sub || !claims.email || claims.email_verified !== true) return null;
    if (!nonce || claims.nonce !== nonce) return null;
    return { sub: claims.sub, email: claims.email.toLowerCase() };
  } catch {
    return null;
  }
}
