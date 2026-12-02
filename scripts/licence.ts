#!/usr/bin/env bun
/**
 * Licence keys for "$10 per send-as address per month" (key = number of paid addresses).
 * Keys are verified offline inside the extension; they contain no email address.
 *
 *   bun scripts/licence.ts keygen [--out /path/outside/the/repo/licence-private.jwk]
 *       Makes a P-256 key pair. Paste the printed PUBLIC key into LICENCE_PUBLIC_KEY in
 *       apps/extension/src/core/licence.ts. Keep the private key secret and OUT of the repo.
 *   bun scripts/licence.ts issue --addresses 3 --days 35 [--id sub_123] --private /path/to/licence-private.jwk
 *       Prints a licence key valid for N days (use the Stripe period end + a few days).
 *   bun scripts/licence.ts verify <key> --public <base64url public key>
 */
import { chmod } from "node:fs/promises";
import { resolve } from "node:path";
import { isInside } from "./lib/paths";
import { verifyLicence } from "../apps/extension/src/core/licence";
import { generateLicenceKeys, signLicence } from "../apps/extension/src/core/licence-sign";

const [command, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const index = rest.indexOf(`--${name}`);
  return index >= 0 ? rest[index + 1] : undefined;
};

if (command === "keygen") {
  const { publicKey, privateKeyJwk } = await generateLicenceKeys();
  const out = flag("out");
  if (out) {
    if (isInside(resolve(import.meta.dir, ".."), out)) {
      // Keep the private key out of the working tree where it could be committed.
      console.error("Refusing to write the private key inside the repository. Choose a path outside it.");
      process.exit(1);
    }
    await Bun.write(out, JSON.stringify(privateKeyJwk));
    await chmod(out, 0o600);
    console.log(
      `Private key written to ${out} (mode 600). Back it up somewhere safe: without it you can't issue licences.`,
    );
  } else {
    console.log("PRIVATE KEY (copy it to a secret store; it is shown only once):");
    console.log(JSON.stringify(privateKeyJwk));
  }
  console.log(`\nPUBLIC KEY (paste into LICENCE_PUBLIC_KEY in apps/extension/src/core/licence.ts):\n${publicKey}`);
} else if (command === "issue") {
  const addresses = Number(flag("addresses"));
  const days = Number(flag("days") ?? 35);
  const keyPath = flag("private") ?? process.env.LICENCE_PRIVATE_KEY_FILE;
  if (!Number.isInteger(addresses) || addresses < 1)
    throw new Error("--addresses must be a whole number of at least 1");
  if (!keyPath) throw new Error("Pass --private <path to the private key file> (or set LICENCE_PRIVATE_KEY_FILE)");
  const jwk = JSON.parse(await Bun.file(keyPath).text()) as JsonWebKey;
  const now = Math.floor(Date.now() / 1000);
  console.log(
    await signLicence(jwk, { v: 1, id: flag("id") ?? `manual-${now}`, addresses, iat: now, exp: now + days * 86_400 }),
  );
} else if (command === "verify") {
  const payload = await verifyLicence(rest[0] ?? "", flag("public"));
  console.log(JSON.stringify({ ...payload, expires: new Date(payload.exp * 1000).toISOString() }, null, 2));
} else {
  console.error("Usage: bun scripts/licence.ts keygen | issue | verify  (see the header of this file)");
  process.exit(1);
}
