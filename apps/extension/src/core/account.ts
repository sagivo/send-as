import { loadSettings, saveSettings } from "./settings";
import type { Store } from "./store";
import type { Sender } from "./types";
import type { Vault } from "./vault";

/**
 * The Send As relay account, from this browser's point of view. Only the email is stored in the clear;
 * the relay's session token lives in the passphrase vault (under SESSION_SECRET_ID, and copied under
 * each hosted address's id because that is where the send pipeline looks for a sender's secret).
 */
export interface Account {
  email: string;
  signedInAt: number;
}

const KEY = "account";
export const SESSION_SECRET_ID = "hosted-session";

export const loadAccount = (store: Store) => store.get<Account>(KEY);

export const hostedSenders = (senders: Sender[]) => senders.filter((s) => s.transport.kind === "hosted");

/** Keeps the new session token for the account and every hosted address (sign-in, re-sign-in). */
export async function saveSession(store: Store, vault: Vault, email: string, token: string): Promise<void> {
  await vault.set(SESSION_SECRET_ID, token);
  for (const sender of hostedSenders((await loadSettings(store)).senders)) await vault.set(sender.id, token);
  await store.set(KEY, { email, signedInAt: Date.now() } satisfies Account);
}

/** Signs out: forgets the session. Addresses stay listed but need a fresh sign-in to send. */
export async function signOut(store: Store, vault: Vault): Promise<void> {
  if (await vault.isUnlocked()) {
    await vault.remove(SESSION_SECRET_ID);
    for (const sender of hostedSenders((await loadSettings(store)).senders)) await vault.remove(sender.id);
  }
  await store.remove(KEY);
}

/** Saves a hosted address once its domain is verified. Returns the updated sender. */
export async function addHostedSender(
  store: Store,
  vault: Vault,
  input: { email: string; name: string; gmailAddress: string },
  token: string,
): Promise<Sender> {
  const sender: Sender = {
    id: crypto.randomUUID(),
    email: input.email.trim().toLowerCase(),
    name: input.name.trim().replace(/[\r\n]/g, " "),
    gmailAddress: input.gmailAddress.trim().toLowerCase(),
    transport: { kind: "hosted" },
    copy: "bcc",
    verifiedAt: Date.now(),
  };
  await vault.set(sender.id, token);
  const settings = await loadSettings(store);
  settings.senders.push(sender);
  await saveSettings(store, settings);
  return sender;
}
