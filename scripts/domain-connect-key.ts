#!/usr/bin/env bun
/**
 * Signing key for one-click DNS links (Domain Connect; see apps/hosted/src/domain-connect.ts).
 *
 *   bun scripts/domain-connect-key.ts --out /path/outside/the/repo/domain-connect-private.pem
 *
 * Writes the private key (PKCS#8 PEM) and prints the TXT records to publish for the public key. Then:
 *   1. Add the TXT records at _dcpubkeyv1.getsendas.com (every printed value, same name).
 *   2. wrangler secret put DOMAIN_CONNECT_PRIVATE_KEY < /path/to/domain-connect-private.pem   (in apps/hosted)
 *   3. Submit apps/hosted/domain-connect/getsendas.com.email.json to github.com/Domain-Connect/Templates and, for
 *      Cloudflare, email domain-connect@cloudflare.com (see docs in that PR). Turn the secret on once it's live.
 * The private key never goes in the repo (this refuses to write inside it).
 */
import { chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { publicKeyTxtValues } from "./lib/domain-connect-key";
import { isInside } from "./lib/paths";

const out = process.argv[process.argv.indexOf("--out") + 1];
if (!out || !process.argv.includes("--out")) {
  console.error("Usage: bun scripts/domain-connect-key.ts --out /path/outside/the/repo/domain-connect-private.pem");
  process.exit(1);
}
if (isInside(resolve(import.meta.dir, ".."), out)) {
  console.error("Refusing to write the private key inside the repository. Choose a path outside it.");
  process.exit(1);
}

const { publicKey, privateKey } = (await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;

const pkcs8 = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey))));
await Bun.write(
  out,
  `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----\n`,
);
await chmod(out, 0o600);
console.log(`Private key written to ${out} (mode 600). Back it up: rotating means publishing a new key label.\n`);
console.log("Publish these TXT records, all at the name _dcpubkeyv1.getsendas.com:");
for (const value of publicKeyTxtValues(new Uint8Array(await crypto.subtle.exportKey("spki", publicKey))))
  console.log(`  ${value}`);
