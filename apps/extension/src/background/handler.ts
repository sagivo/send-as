import { getLicenceStatus, licensedSenders, type LicenceStatus } from "../core/licence";
import { isEmail } from "../core/mime";
import { sendDraft } from "../core/send";
import { loadSettings, saveSettings } from "../core/settings";
import type { Store } from "../core/store";
import type { FetchFn } from "../core/transports";
import type { HealthRecord, Request, SendOutcome, StateResponse } from "../core/types";
import { WrongPassphraseError, type Vault } from "../core/vault";

export interface HandlerDeps {
  settings: Store;
  vault: Vault;
  fetch: FetchFn;
  openOptions(): Promise<void>;
  /** Test hook: override the billing switch / licence public key. */
  licence?: { live?: boolean; publicKey?: string };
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

  async function state(): Promise<StateResponse> {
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
    }
  };
}
