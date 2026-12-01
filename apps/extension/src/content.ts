import { startContent, type ContentApi } from "./content/controller";
import type { Draft, Request, SendOutcome, StateResponse } from "./core/types";

const call = <T>(message: Request): Promise<T> => chrome.runtime.sendMessage(message) as Promise<T>;

const api: ContentApi = {
  state: () => call<StateResponse>({ type: "state" }),
  send: (senderId: string, attemptId: string, draft: Draft) =>
    call<SendOutcome>({ type: "send", senderId, attemptId, draft }),
  remember: (senderId) => call<void>({ type: "remember", senderId }),
  openUnlock: () => call<void>({ type: "openUnlock" }),
  openSettings: () => call<void>({ type: "openUnlock" }),
  reportAccount: (account) => call<void>({ type: "account", account }),
  reportHealth: (ok, missing) => call<void>({ type: "health", ok, missing }),
};

startContent(document, api);
