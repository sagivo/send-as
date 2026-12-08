import { expect, test } from "bun:test";
import { publicKeyTxtValues } from "./domain-connect-key";

test("splits the key into numbered TXT values that fit a DNS string and reassemble", async () => {
  const { publicKey } = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", publicKey));
  const values = publicKeyTxtValues(spki);
  expect(values.length).toBeGreaterThan(1);
  values.forEach((v, i) => {
    expect(v.length).toBeLessThanOrEqual(255);
    expect(v.startsWith(`p=${i + 1},a=RS256,d=`)).toBe(true);
  });
  const joined = values.map((v) => v.split(",d=")[1]).join("");
  expect(Uint8Array.from(atob(joined), (c) => c.charCodeAt(0))).toEqual(spki);
});
