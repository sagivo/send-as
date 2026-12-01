/**
 * Signs licence keys in the format the extension verifies offline
 * (`sab1.<payload>.<signature>`, ECDSA P-256 / SHA-256). Kept self-contained;
 * src/index.test.ts checks its output against the extension's own verifier,
 * so a format drift fails the tests.
 */
export interface LicencePayload {
  v: 1;
  id: string;
  addresses: number;
  iat: number;
  exp: number;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export async function signLicence(privateKeyJwk: JsonWebKey, payload: LicencePayload): Promise<string> {
  const key = await crypto.subtle.importKey("jwk", privateKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);
  const body = `sab1.${b64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(signature))}`;
}
