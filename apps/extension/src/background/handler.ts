import { loadAccount, saveSession, SESSION_SECRET_ID, signOut, syncHosted } from "../core/account";
import { getAccount } from "../core/hosted-api";
import { getLicenceStatus, licensedSenders, type LicenceStatus } from "../core/licence";
import { isEmail } from "../core/mime";
import { sendDraft } from "../core/send";
import { loadSettings, saveSettings } from "../core/settings";
import type { Store } from "../core/store";
import { TransportError, type FetchFn } from "../core/transports";
import type { HealthRecord, Request, SendOutcome, SignInResult, StateResponse, SyncResult } from "../core/types";
import { LockedError, WrongPassphraseError, type Vault } from "../core/vault";

export interface HandlerDeps {
  settings: Store;
  vault: Vault;
  /** Memory-only storage (chrome.storage.session) for a sign-in waiting on a passphrase. Never disk. */
  session?: Store | null;
  fetch: FetchFn;
  openOptions(): Promise<void>;
  /** Test hook: override the billing switch / licence public key. */
  licence?: { live?: boolean; publicKey?: string };
  /** Google sign-in → Send As session (chrome.identity in the real background). */
  signIn?: () => Promise<{ token: string; email: string }>;
  /** Opens the website's account page (after a first login with nothing set up yet). */
  openApp?: () => Promise<void>;
  /** Called when a pending post-Google sign-in appears or clears (e.g. to update the action badge / reopen popup). */
  onPendingChange?: (pending: boolean) => void | Promise<void>;
  now?: () => number;
}

/** How often Gmail's state requests refresh the address list from the account (it's managed on the website). */
export const SYNC_EVERY_MS = 5 * 60_000;
const SYNC_WAIT_MS = 1500;
export const PENDING_SIGN_IN_KEY = "pendingSignIn";
export const PENDING_TTL_MS = 15 * 60_000;

interface PendingSignIn {
  email: string;
  token: string;
  expiresAt: number;
}

/** Context of whoever sent the message: content scripts always have a tab. */
export interface Origin {
  fromContentScript: boolean;
}

/**
 * The background brain, separated from chrome.* so it can be tested.
 * Messages from Gmail pages (content scripts) can read state and send, but can
 * never unlock, lock or change settings.
 */
export function createHandler(deps: HandlerDeps) {
  const done = new Map<string, SendOutcome>();
  const inflight = new Map<string, Promise<SendOutcome>>();
  const now = deps.now ?? Date.now;
  let lastSync = 0;
  let syncing: Promise<SyncResult> | null = null;
  let memoryPending: PendingSignIn | null = null;

  async function writePending(pending: PendingSignIn | null): Promise<void> {
    if (deps.session) {
      if (pending) await deps.session.set(PENDING_SIGN_IN_KEY, pending);
      else await deps.session.remove(PENDING_SIGN_IN_KEY);
    } else {
      memoryPending = pending;
    }
    try {
      await deps.onPendingChange?.(pending !== null);
    } catch {
      // UI hints (badge / reopen) are best-effort and must never fail auth.
    }
  }

  async function readPending(): Promise<PendingSignIn | null> {
    const raw = deps.session ? await deps.session.get<PendingSignIn>(PENDING_SIGN_IN_KEY) : memoryPending;
    if (!raw || typeof raw.email !== "string" || typeof raw.token !== "string" || typeof raw.expiresAt !== "number")
      return null;
    if (raw.expiresAt < now()) {
      await writePending(null);
      return null;
    }
    return raw;
  }

  async function finishSignIn(email: string, token: string): Promise<SignInResult> {
    await saveSession(deps.settings, deps.vault, email, token);
    await writePending(null);
    const result = await sync();
    // Nothing set up yet: continue on the website, where addresses and the plan are managed.
    if (result.ok && !result.addresses.length) await deps.openApp?.();
    return { ok: true, email, sync: result };
  }

  /** Reads the account and mirrors its addresses locally. One at a time. */
  function sync(): Promise<SyncResult> {
    syncing ??= (async (): Promise<SyncResult> => {
      if (!(await loadAccount(deps.settings))) return { ok: false, code: "signedOut" };
      let token: string | undefined;
      try {
        token = await deps.vault.get(SESSION_SECRET_ID);
      } catch (error) {
        if (error instanceof LockedError) return { ok: false, code: "locked" };
        throw error;
      }
      if (!token) return { ok: false, code: "signedOut" };
      try {
        const account = await getAccount(deps.fetch, token);
        const senders = await syncHosted(deps.settings, account, now());
        lastSync = now();
        return {
          ok: true,
          email: account.email,
          addresses: senders.map((s) => ({ email: s.email, ready: !!s.verifiedAt })),
          plan: { status: account.billing?.status ?? "none", quantity: account.billing?.quantity ?? 0 },
        };
      } catch (error) {
        if (error instanceof TransportError && error.stage === "auth") {
          await signOut(deps.settings, deps.vault);
          return { ok: false, code: "expired", message: error.message };
        }
        return {
          ok: false,
          code: "offline",
          message: error instanceof Error ? error.message : "Couldn't reach Send As.",
        };
      }
    })().finally(() => (syncing = null));
    return syncing;
  }

  async function state(): Promise<StateResponse> {
    // Addresses added on the website show up in Gmail without opening the popup (throttled, never blocks long).
    if (now() - lastSync > SYNC_EVERY_MS && (await loadAccount(deps.settings)) && (await deps.vault.isUnlocked()))
      await Promise.race([sync().catch(() => undefined), new Promise((r) => setTimeout(r, SYNC_WAIT_MS))]);
    const settings = await loadSettings(deps.settings);
    const licence: LicenceStatus = await getLicenceStatus(deps.settings, Date.now(), deps.licence);
    return {
      // Only addresses that passed "Test connection" and are covered by the licence (once billing is live).
      senders: licensedSenders(settings.senders, licence)
        .filter((sender) => sender.verifiedAt)
        .map(({ id, email, name }) => ({ id, email, name })),
      locked: !(await deps.vault.isUnlocked()),
      rememberLast: settings.rememberLast,
      lastSenderId: settings.lastSenderId,
    };
  }

  /** One send per attemptId: a retry or a double click returns the first result. */
  function send(senderId: string, attemptId: string, draft: Parameters<typeof sendDraft>[2]): Promise<SendOutcome> {
    const finished = done.get(attemptId);
    if (finished) return Promise.resolve(finished);
    const running = inflight.get(attemptId);
    if (running) return running;
    const job = sendDraft(
      { settings: deps.settings, vault: deps.vault, fetch: deps.fetch, licence: deps.licence },
      senderId,
      draft,
    )
      .then((outcome) => {
        if (outcome.ok) {
          done.set(attemptId, outcome);
          setTimeout(() => done.delete(attemptId), 10 * 60_000);
        }
        return outcome;
      })
      .finally(() => inflight.delete(attemptId));
    inflight.set(attemptId, job);
    return job;
  }

  return async function handle(request: Request, origin: Origin): Promise<unknown> {
    switch (request.type) {
      case "state":
        return state();
      case "send":
        return send(request.senderId, request.attemptId, request.draft);
      case "remember": {
        const settings = await loadSettings(deps.settings);
        settings.lastSenderId = request.senderId;
        await saveSettings(deps.settings, settings);
        return;
      }
      case "health": {
        const record: HealthRecord = { ok: request.ok, missing: request.missing, at: Date.now() };
        await deps.settings.set("health", record);
        return;
      }
      case "account": {
        const { email, name } = request.account ?? {};
        if (typeof email !== "string" || !isEmail(email) || email.length > 254) return;
        await deps.settings.set("gmailAccount", {
          email: email.toLowerCase(),
          name: typeof name === "string" ? name.replace(/[\r\n]/g, " ").slice(0, 100) : "",
        });
        return;
      }
      case "openUnlock":
        await deps.openOptions();
        return;
      case "unlock": {
        if (origin.fromContentScript) return { ok: false, message: "Not allowed." };
        try {
          await deps.vault.unlock(request.passphrase);
          return { ok: true };
        } catch (error) {
          return { ok: false, message: error instanceof WrongPassphraseError ? error.message : "Couldn't unlock." };
        }
      }
      case "lock":
        if (origin.fromContentScript) return { ok: false };
        await deps.vault.lock();
        return { ok: true };
      case "signIn": {
        if (origin.fromContentScript || !deps.signIn) return { ok: false, message: "Not allowed." };
        try {
          const session = await deps.signIn();
          if (await deps.vault.isUnlocked()) return await finishSignIn(session.email, session.token);
          // Vault doesn't exist yet or is locked: hold the session in memory-only session storage until
          // the user creates or enters their passphrase (never written to disk unencrypted).
          await writePending({ email: session.email, token: session.token, expiresAt: now() + PENDING_TTL_MS });
          return { ok: true, email: session.email, needsPassphrase: true } satisfies SignInResult;
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : "Sign-in didn't complete." };
        }
      }
      case "pendingSignIn": {
        if (origin.fromContentScript) return { email: null };
        const pending = await readPending();
        return { email: pending?.email ?? null };
      }
      case "completeSignIn": {
        if (origin.fromContentScript) return { ok: false, message: "Not allowed." };
        const pending = await readPending();
        if (!pending)
          return {
            ok: false,
            code: "expired",
            message: "Sign-in timed out. Please sign in with Google again.",
          } satisfies SignInResult;
        if (!(await deps.vault.isUnlocked())) {
          try {
            if (await deps.vault.exists()) await deps.vault.unlock(request.passphrase);
            else await deps.vault.create(request.passphrase);
          } catch (error) {
            return {
              ok: false,
              message:
                error instanceof WrongPassphraseError
                  ? error.message
                  : error instanceof Error
                    ? error.message
                    : "Couldn't unlock.",
            } satisfies SignInResult;
          }
        }
        return finishSignIn(pending.email, pending.token);
      }
      case "cancelSignIn":
        if (origin.fromContentScript) return { ok: false };
        await writePending(null);
        return { ok: true };
      case "signOut":
        if (origin.fromContentScript) return { ok: false };
        await writePending(null);
        await signOut(deps.settings, deps.vault);
        return { ok: true };
      case "sync":
        if (origin.fromContentScript) return { ok: false, code: "signedOut" } satisfies SyncResult;
        return sync();
    }
  };
}
