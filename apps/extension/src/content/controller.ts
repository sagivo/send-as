import { senderForThread } from "../core/reply";
import type { Draft, GmailAccount, PublicSender, SendOutcome, StateResponse } from "../core/types";
import { readAccount } from "../gmail/account";
import { watchComposes, type ComposeHandle } from "../gmail/compose";
import { resolveThread } from "../gmail/thread";
import { createPicker, type Picker } from "../ui/picker";

/** Everything the content script needs from the rest of the extension. */
export interface ContentApi {
  state(): Promise<StateResponse>;
  send(senderId: string, attemptId: string, draft: Draft): Promise<SendOutcome>;
  remember(senderId: string | null): Promise<void>;
  openUnlock(): Promise<void>;
  openSettings(): Promise<void>;
  reportHealth(ok: boolean, missing: string[]): Promise<void>;
  reportAccount?(account: GmailAccount): Promise<void>;
}

interface Active {
  handle: ComposeHandle;
  picker: Picker;
  attemptId: string;
  sending: boolean;
}

const COPY_NOTE: Record<string, string> = {
  pending: "A copy is on its way to your Gmail (your filter files it).",
  filed: "A copy was saved to your Gmail Sent folder.",
  none: "",
};

/**
 * Wires the From picker into every compose window and intercepts Send when an
 * address other than Gmail's own is chosen. Fails open: if the Gmail adapter
 * can't find what it needs, nothing is changed and Gmail sends normally.
 */
export function startContent(
  doc: Document,
  api: ContentApi,
  options: { closeDelayMs?: number; fetch?: typeof fetch; pathname?: string; requireTrusted?: boolean } = {},
): () => void {
  const active: Active[] = [];
  let state: StateResponse = { senders: [], locked: true, rememberLast: true, lastSenderId: null };
  const closeDelay = options.closeDelayMs ?? 700;

  const refresh = async () => {
    try {
      state = await api.state();
    } catch {
      // Extension was reloaded or is asleep: keep the last known state.
    }
  };

  const find = (target: EventTarget | null) => active.find((entry) => entry.handle.isSendTarget(target)) ?? null;
  const findByNode = (target: EventTarget | null) =>
    target instanceof Node ? (active.find((entry) => entry.handle.root.contains(target)) ?? null) : null;

  const fallback = (entry: Active, message: string) => {
    entry.picker.setStatus(message, "error", {
      label: "Send with Gmail instead",
      run: () => {
        entry.picker.select(null);
        entry.picker.setStatus("Using Gmail's own address. Press Send when you're ready.", "info");
      },
    });
  };

  async function trySend(entry: Active) {
    if (entry.sending) return;
    const senderId = entry.picker.selected();
    if (!senderId) return;
    await refresh();
    const sender = state.senders.find((s) => s.id === senderId);
    if (!sender) return fallback(entry, "That address was removed in settings.");

    const read = entry.handle.readDraft();
    if (read.problems.length) return fallback(entry, read.problems.join(" "));
    const draft = { ...read.draft, attachments: entry.picker.attachments() };

    entry.sending = true;
    entry.picker.setBusy(true);
    entry.picker.setStatus(`Sending as ${sender.email}…`);
    // Replies: keep the conversation threaded using the original's Message-ID.
    let unthreaded = false;
    if (entry.handle.isReply()) {
      const thread = await resolveThread(
        entry.handle,
        options.fetch ?? fetch.bind(globalThis),
        options.pathname ?? doc.location?.pathname ?? "",
      );
      if (thread) Object.assign(draft, thread);
      else unthreaded = true;
    }
    let outcome: SendOutcome;
    try {
      outcome = await api.send(senderId, entry.attemptId, draft);
    } catch {
      outcome = {
        ok: false,
        code: "transport",
        message: "The extension couldn't be reached. Reload Gmail and try again.",
        retryable: true,
      };
    }
    entry.sending = false;
    entry.picker.setBusy(false);

    if (outcome.ok) {
      entry.attemptId = crypto.randomUUID();
      entry.picker.clearAttachments();
      void api.remember(senderId);
      const note =
        outcome.copy === "failed"
          ? `The Gmail copy failed: ${outcome.copyError ?? "unknown error"}.`
          : COPY_NOTE[outcome.copy];
      const thread = unthreaded
        ? " We couldn't read the original message's headers, so this reply may start a new thread for the recipient."
        : "";
      entry.picker.setStatus(
        `Sent as ${sender.email}. ${note}${thread}`.trim(),
        outcome.copy === "failed" ? "error" : unthreaded ? "info" : "success",
      );
      setTimeout(() => {
        if (!entry.handle.discard())
          entry.picker.setStatus(`Sent as ${sender.email}. You can close this window.${thread}`, "success");
      }, closeDelay);
    } else if (outcome.code === "locked") {
      entry.picker.setStatus("Send As is locked.", "error", {
        label: "Unlock",
        run: () => void api.openUnlock(),
      });
    } else {
      if (!outcome.retryable) entry.attemptId = crypto.randomUUID();
      fallback(entry, outcome.message);
    }
  }

  const intercepts = (entry: Active | null): entry is Active => !!entry && entry.picker.selected() !== null;

  // Only a real user gesture may trigger a relayed send; a script-made click is swallowed, never sent.
  const requireTrusted = options.requireTrusted ?? true;
  const onClick = (event: MouseEvent) => {
    const entry = find(event.target);
    if (!intercepts(entry)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (requireTrusted && !event.isTrusted) return;
    void trySend(entry);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    const entry = findByNode(event.target);
    if (!intercepts(entry)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (requireTrusted && !event.isTrusted) return;
    void trySend(entry);
  };
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("keydown", onKey, true);

  // Tell the options page who is signed in, so adding an address is mostly pre-filled.
  let lastAccount = "";
  const reportAccount = () => {
    const account = readAccount(doc);
    const key = account ? `${account.email}|${account.name}` : "";
    if (!account || key === lastAccount) return;
    lastAccount = key;
    void api.reportAccount?.(account)?.catch(() => {});
  };
  reportAccount();
  const accountTimer = setInterval(reportAccount, 5000);

  const onCompose = async (handle: ComposeHandle) => {
    const health = handle.health();
    void api.reportHealth(health.ok, health.missing);
    if (!health.ok) return; // fail open: leave Gmail alone

    await refresh();
    const senders: PublicSender[] = state.senders;
    const initial = handle.isReply()
      ? senderForThread(handle.threadParticipants(), senders)
      : state.rememberLast && senders.some((s) => s.id === state.lastSenderId)
        ? state.lastSenderId
        : null;

    const showLockHint = (selectedId: string | null) => {
      if (state.locked && selectedId) {
        entry.picker.setStatus("Send As is locked.", "info", {
          label: "Unlock",
          run: () => void api.openUnlock(),
        });
      }
    };

    const entry: Active = {
      handle,
      attemptId: crypto.randomUUID(),
      sending: false,
      picker: createPicker({
        doc,
        senders,
        defaultLabel: "Gmail address (default)",
        selectedId: initial,
        onChange: (id) => showLockHint(id),
        onUnlock: () => void api.openUnlock(),
      }),
    };
    const { anchor, mode } = handle.mountPoint();
    if (mode === "before") anchor.parentElement?.insertBefore(entry.picker.element, anchor);
    else {
      entry.picker.floating();
      if (getComputedStyle(anchor).position === "static") anchor.style.position = "relative";
      anchor.append(entry.picker.element);
    }
    if (!senders.length) {
      entry.picker.setStatus("Add a sending address to use this picker.", "info", {
        label: "Open settings",
        run: () => void api.openSettings(),
      });
    } else if (state.locked) {
      showLockHint(initial);
    }
    active.push(entry);
  };

  const stop = watchComposes(
    doc,
    (handle) => void onCompose(handle),
    (missing) => void api.reportHealth(false, missing),
  );
  return () => {
    stop();
    clearInterval(accountTimer);
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("keydown", onKey, true);
    for (const entry of active) entry.picker.element.remove();
    active.length = 0;
  };
}
