import type { AccountState } from "./hosted-api";
import { loadSettings, saveSettings } from "./settings";
import type { Store } from "./store";
import type { GmailAccount, Sender } from "./types";
import type { Vault } from "./vault";

/**
 * The Send As relay account, from this browser's point of view. Only the email is stored in the clear; the relay's
 * session token lives in the passphrase vault under SESSION_SECRET_ID and is the secret for every hosted address.
 * The addresses themselves are managed on the website and copied here by `syncHosted`.
 */
export interface Account {
  email: string;
  signedInAt: number;
  /** Last successful sync with the relay (epoch ms). */
  syncedAt?: number;
}

const KEY = "account";
export const SESSION_SECRET_ID = "hosted-session";

export const loadAccount = (store: Store) => store.get<Account>(KEY);
export const hostedSenders = (senders: Sender[]) => senders.filter((s) => s.transport.kind === "hosted");
/** The vault entry that holds a sender's secret. */
export const secretIdFor = (sender: Pick<Sender, "id" | "transport">) =>
  sender.transport.kind === "hosted" ? SESSION_SECRET_ID : sender.id;

export async function saveSession(store: Store, vault: Vault, email: string, token: string): Promise<void> {
  await vault.set(SESSION_SECRET_ID, token);
  await store.set(KEY, { email, signedInAt: Date.now() } satisfies Account);
}

/** Signs out: forgets the session and the hosted addresses (they come back on the next login). */
export async function signOut(store: Store, vault: Vault): Promise<void> {
  if (await vault.isUnlocked()) await vault.remove(SESSION_SECRET_ID);
  const settings = await loadSettings(store);
  const removed = new Set(hostedSenders(settings.senders).map((s) => s.id));
  settings.senders = settings.senders.filter((s) => !removed.has(s.id));
  if (settings.lastSenderId && removed.has(settings.lastSenderId)) settings.lastSenderId = null;
  await saveSettings(store, settings);
  await store.remove(KEY);
}

/**
 * Mirrors the account's addresses into local senders (keeping ids stable so "remember last" survives).
 * Only verified addresses can be picked in Gmail (`verifiedAt`); pending ones wait for their DNS on the website.
 */
export async function syncHosted(store: Store, account: AccountState, now = Date.now()): Promise<Sender[]> {
  const settings = await loadSettings(store);
  const gmail = (await store.get<GmailAccount>("gmailAccount"))?.email ?? account.email;
  const existing = new Map(hostedSenders(settings.senders).map((s) => [s.email, s]));
  const hosted: Sender[] = account.addresses.map((a) => {
    const known = existing.get(a.email);
    return {
      id: known?.id ?? crypto.randomUUID(),
      email: a.email,
      name: a.name,
      gmailAddress: known?.gmailAddress ?? gmail,
      transport: { kind: "hosted" },
      copy: "bcc",
      verifiedAt: a.status === "verified" ? (known?.verifiedAt ?? now) : undefined,
    };
  });
  const ids = new Set(hosted.map((s) => s.id));
  settings.senders = [...settings.senders.filter((s) => s.transport.kind !== "hosted"), ...hosted];
  if (
    settings.lastSenderId &&
    !ids.has(settings.lastSenderId) &&
    !settings.senders.some((s) => s.id === settings.lastSenderId)
  )
    settings.lastSenderId = null;
  await saveSettings(store, settings);
  const record = await loadAccount(store);
  if (record)
    await store.set(KEY, { ...record, email: account.email || record.email, syncedAt: now } satisfies Account);
  return hosted;
}
