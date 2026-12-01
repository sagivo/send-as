import { b64url, encodePayload, type LicencePayload } from "./licence";

/**
 * Issuing side of licences. NOT bundled into the extension (nothing imports it
 * there): it is used by `scripts/licence.ts` and the tests. The private key
 * never belongs in the repo or the extension.
 */
export async function generateLicenceKeys(): Promise<{ publicKey: string; privateKeyJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  return { publicKey, privateKeyJwk: await crypto.subtle.exportKey("jwk", pair.privateKey) };
}

export async function signLicence(privateKeyJwk: JsonWebKey, payload: LicencePayload): Promise<string> {
  const key = await crypto.subtle.importKey("jwk", privateKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);
  const body = `sab1.${encodePayload(payload)}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(signature))}`;
}
