import { secretIdFor } from "./account";
import { getLicenceStatus, licensedSenders } from "./licence";
import { buildMessage, isEmail, newMessageId } from "./mime";
import { loadSettings } from "./settings";
import type { Store } from "./store";
import { appendViaRelay, transportFor, TransportError, type FetchFn, type OutgoingMessage } from "./transports";
import { domainOf, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, type Draft, type SendOutcome } from "./types";
import { LockedError, type Vault } from "./vault";

export interface SendDeps {
  settings: Store;
  vault: Vault;
  fetch: FetchFn;
  /** Test hook: override the billing switch / licence public key. */
  licence?: { live?: boolean; publicKey?: string };
}

const MAX_RECIPIENTS = 50;

/** Validates what the Gmail adapter read. Returns an error message or null. */
export function validateDraft(draft: Draft): string | null {
  const all = [...draft.to, ...draft.cc, ...draft.bcc];
  if (!all.length) return "Add at least one recipient.";
  if (all.length > MAX_RECIPIENTS) return `You can send to at most ${MAX_RECIPIENTS} recipients at once.`;
  const bad = all.find((address) => !isEmail(address));
  if (bad) return `"${bad.slice(0, 80)}" isn't a valid email address.`;
  if (draft.subject.length > 998) return "The subject is too long.";
  const files = draft.attachments ?? [];
  if (files.length > MAX_ATTACHMENTS) return `Attach at most ${MAX_ATTACHMENTS} files.`;
  const bytes = files.reduce((sum, file) => sum + Math.floor((file.contentBase64.length * 3) / 4), 0);
  if (bytes > MAX_ATTACHMENT_BYTES) return "Attachments are limited to 14 MB in total.";
  return null;
}

const unique = (list: string[]) => [...new Map(list.map((email) => [email.toLowerCase(), email])).values()];

/**
 * Sends one message with the chosen address: builds it, hands it to the
 * address's transport, then arranges the Gmail Sent copy. Nothing is stored.
 */
export async function sendDraft(deps: SendDeps, senderId: string, draft: Draft): Promise<SendOutcome> {
  const invalid = validateDraft(draft);
  if (invalid) return { ok: false, code: "invalid", message: invalid, retryable: false };

  const settings = await loadSettings(deps.settings);
  const sender = settings.senders.find((s) => s.id === senderId);
  if (!sender)
    return {
      ok: false,
      code: "not_found",
      message: "That sending address was removed. Pick another From address.",
      retryable: false,
    };

  // Once billing is live only licensed addresses may send (the picker already hides the others).
  const licence = await getLicenceStatus(deps.settings, Date.now(), deps.licence);
  if (!licensedSenders(settings.senders, licence).some((s) => s.id === sender.id)) {
    return {
      ok: false,
      code: "invalid",
      message: "No licence covers this address. Add a licence in Send As settings, or send with Gmail instead.",
      retryable: false,
    };
  }

  let secret: string | undefined;
  try {
    secret = await deps.vault.get(secretIdFor(sender));
  } catch (error) {
    if (error instanceof LockedError) return { ok: false, code: "locked", message: error.message, retryable: true };
    throw error;
  }
  if (!secret)
    return {
      ok: false,
      code: "not_found",
      message:
        sender.transport.kind === "hosted"
          ? "You're signed out of Send As. Click the Send As icon and log in again."
          : "This address has no saved key. Re-enter it in Settings.",
      retryable: false,
    };

  const to = unique(draft.to);
  const cc = unique(draft.cc);
  let bcc = unique(draft.bcc);
  const copyViaBcc = sender.copy === "bcc";
  const visible = new Set([...to, ...cc, ...bcc].map((e) => e.toLowerCase()));
  if (copyViaBcc && !visible.has(sender.gmailAddress.toLowerCase())) bcc = [...bcc, sender.gmailAddress];

  const messageId = newMessageId(domainOf(sender.email));
  const date = new Date();
  const mime = {
    from: { email: sender.email, name: sender.name || undefined },
    to,
    cc,
    subject: draft.subject || "(no subject)",
    text: draft.text,
    html: draft.html,
    messageId,
    date,
    inReplyTo: draft.inReplyTo,
    references: draft.references,
    attachments: draft.attachments,
  };
  const raw = buildMessage(mime);
  const recipients = unique([...to, ...cc, ...bcc]);
  const message: OutgoingMessage = {
    from: { email: sender.email, name: sender.name },
    // API providers need a To: use the sender's own address for bcc-only mail.
    to: to.length || cc.length ? to : [sender.email],
    cc,
    bcc,
    subject: mime.subject,
    html: draft.html,
    text: draft.text,
    messageId,
    inReplyTo: draft.inReplyTo,
    references: draft.references,
    attachments: draft.attachments,
  };

  try {
    await transportFor(sender).send({ sender, secret, message, raw, recipients, fetch: deps.fetch });
  } catch (error) {
    if (error instanceof TransportError)
      return { ok: false, code: "transport", message: error.message, retryable: error.retryable };
    return {
      ok: false,
      code: "transport",
      message: "Something went wrong while sending. Please try again.",
      retryable: true,
    };
  }

  if (sender.copy === "imap") {
    try {
      // The filed copy shows who was Bcc'd, like Gmail's own Sent folder.
      await appendViaRelay(sender, secret, buildMessage({ ...mime, bcc: draft.bcc }), deps.fetch);
      return { ok: true, messageId, copy: "filed" };
    } catch (error) {
      const reason = error instanceof TransportError ? error.message : "The copy couldn't be saved.";
      return { ok: true, messageId, copy: "failed", copyError: reason };
    }
  }
  return { ok: true, messageId, copy: copyViaBcc ? "pending" : "none" };
}
