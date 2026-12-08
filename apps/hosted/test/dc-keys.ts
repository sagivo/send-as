/** A throwaway signing key and the host-side signature check, shared by the Domain Connect tests. */
const pair = (await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
export const privatePem = `-----BEGIN PRIVATE KEY-----\n${btoa(
  String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))),
)}\n-----END PRIVATE KEY-----`;

/** Checks a signed query the way a DNS host does: strip sig and key, verify what's left. */
export async function verifies(query: string): Promise<boolean> {
  const sig = /&sig=([^&]+)$/.exec(query)?.[1];
  const signed = query.replace(/&key=[^&]+&sig=[^&]+$/, "");
  if (!sig || signed === query) return false;
  const bytes = Uint8Array.from(atob(decodeURIComponent(sig)), (c) => c.charCodeAt(0));
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, bytes, new TextEncoder().encode(signed));
}
