import type { Store } from "./store";
import type { Sender } from "./types";

/**
 * Billing model: $10 per send-as address per month, any number of addresses
 * (Stripe quantity = number of addresses). There is no server in the loop: a
 * licence is a small signed token, `sab1.<payload>.<signature>`, that the
 * extension verifies offline with an embedded public key (ECDSA P-256). It says
 * how many addresses are paid for and until when. It contains no email address
 * and no mail data, and checking it makes no network request.
 *
 * Billing is NOT live. While BILLING_LIVE is false every feature works without a
 * licence and nothing is enforced; the UI says so. Going live = generate a key
 * pair (`bun scripts/licence.ts keygen`), paste the public key below, set the
 * Stripe links, flip BILLING_LIVE.
 */
export const BILLING_LIVE = false;
export const PRICE_PER_ADDRESS_USD = 10;
/** Base64url of the uncompressed P-256 public key (65 bytes). Empty until a key pair is generated. */
export const LICENCE_PUBLIC_KEY = "";
/** Stripe Payment Link (adjustable quantity) and Customer Portal links. Empty until created. */
export const PAYMENT_LINK_URL = "";
export const PORTAL_URL = "";
/** Days a lapsed licence keeps working, so a late renewal doesn't break sending mid-day. */
export const GRACE_DAYS = 3;

const STORE_KEY = "licence";
const PREFIX = "sab1";
const MAX_ADDRESSES = 10_000;

export interface LicencePayload {
  v: 1;
  /** Stripe subscription id (or any unique id), for support. */
  id: string;
  /** Number of paid addresses (the Stripe quantity). */
  addresses: number;
  /** Issued at / expires at, epoch seconds. */
  iat: number;
  exp: number;
}

export class LicenceError extends Error {}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const unb64url = (text: string): Uint8Array<ArrayBuffer> => {
  const padded = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

export const encodePayload = (payload: LicencePayload) => b64url(new TextEncoder().encode(JSON.stringify(payload)));
export { b64url, unb64url };

/** Verifies the signature and shape of a licence. Throws LicenceError with a user-presentable reason. */
export async function verifyLicence(token: string, publicKey: string = LICENCE_PUBLIC_KEY): Promise<LicencePayload> {
  if (!publicKey) throw new LicenceError("This build can't check licences yet.");
  const [prefix, body, signature, extra] = token.trim().split(".");
  if (prefix !== PREFIX || !body || !signature || extra !== undefined)
    throw new LicenceError("That doesn't look like a Send As licence key.");
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      unb64url(publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      unb64url(signature),
      new TextEncoder().encode(`${PREFIX}.${body}`),
    );
  } catch {
    valid = false;
  }
  if (!valid) throw new LicenceError("That licence key isn't valid (the signature doesn't match).");
  let payload: LicencePayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(unb64url(body))) as LicencePayload;
  } catch {
    throw new LicenceError("That licence key is damaged.");
  }
  if (
    payload.v !== 1 ||
    !Number.isInteger(payload.addresses) ||
    payload.addresses < 1 ||
    payload.addresses > MAX_ADDRESSES ||
    !Number.isFinite(payload.exp)
  ) {
    throw new LicenceError("That licence key is damaged.");
  }
  return payload;
}

export type LicenceStatus =
  /** Billing isn't live: everything works, nothing is enforced. */
  | { kind: "beta"; licence: LicencePayload | null }
  /** Billing is live but there's no licence. */
  | { kind: "none" }
  | { kind: "invalid"; reason: string }
  | { kind: "expired"; licence: LicencePayload }
  | { kind: "active"; licence: LicencePayload; /** Within the grace window after `exp`. */ grace: boolean };

export async function getLicenceStatus(
  store: Store,
  now: number = Date.now(),
  options: { live?: boolean; publicKey?: string } = {},
): Promise<LicenceStatus> {
  const live = options.live ?? BILLING_LIVE;
  const token = await store.get<string>(STORE_KEY);
  let licence: LicencePayload | null = null;
  let problem: string | null = null;
  if (token) {
    try {
      licence = await verifyLicence(token, options.publicKey);
    } catch (error) {
      problem = error instanceof LicenceError ? error.message : "That licence key couldn't be read.";
    }
  }
  if (!live) return { kind: "beta", licence };
  if (problem) return { kind: "invalid", reason: problem };
  if (!licence) return { kind: "none" };
  const nowSec = now / 1000;
  if (nowSec <= licence.exp) return { kind: "active", licence, grace: false };
  if (nowSec <= licence.exp + GRACE_DAYS * 86_400) return { kind: "active", licence, grace: true };
  return { kind: "expired", licence };
}

/** How many addresses may be used: null = no limit (beta), 0 = none. */
export function allowedAddresses(status: LicenceStatus): number | null {
  if (status.kind === "beta") return null;
  return status.kind === "active" ? status.licence.addresses : 0;
}

/**
 * The addresses covered by the licence: the oldest N, in the order they were added.
 * Addresses on the Send As relay are billed by the relay itself, so they never use up (or need) a licence.
 */
export function licensedSenders<T extends { id: string; transport?: { kind: string } }>(
  senders: T[],
  status: LicenceStatus,
): T[] {
  const allowed = allowedAddresses(status);
  if (allowed === null) return senders;
  const hosted = (s: T) => s.transport?.kind === "hosted";
  const covered = new Set(senders.filter((s) => !hosted(s)).slice(0, allowed));
  return senders.filter((s) => hosted(s) || covered.has(s));
}

export async function saveLicence(store: Store, token: string, publicKey?: string): Promise<LicencePayload> {
  const payload = await verifyLicence(token, publicKey);
  await store.set(STORE_KEY, token.trim());
  return payload;
}

export async function clearLicence(store: Store): Promise<void> {
  await store.remove(STORE_KEY);
}

/** Monthly cost for a number of addresses. */
export const monthlyCost = (addresses: number) => addresses * PRICE_PER_ADDRESS_USD;
