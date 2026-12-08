/** Domain Connect public-key DNS records (spec: "Signing"): the key is split over TXT records `p=<n>,a=RS256,d=<base64 chunk>`. */

const CHUNK = 200;

/** TXT values that publish an X.509 (SPKI) public key; add them all at `<label>.<syncPubKeyDomain>`. */
export function publicKeyTxtValues(spki: Uint8Array): string[] {
  const base64 = btoa(String.fromCharCode(...spki));
  const chunks = base64.match(new RegExp(`.{1,${CHUNK}}`, "g")) ?? [];
  return chunks.map((d, i) => `p=${i + 1},a=RS256,d=${d}`);
}
