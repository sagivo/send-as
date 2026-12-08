export type CopyMode = "bcc" | "imap" | "none";

export type TransportConfig =
  | { kind: "hosted" }
  | { kind: "relay"; url: string }
  | { kind: "resend" }
  | { kind: "postmark" }
  | { kind: "sendgrid" }
  | { kind: "mailgun"; domain: string; region: "us" | "eu" };

export type TransportKind = TransportConfig["kind"];

/** A sending address. Contains no secrets: API keys / relay secrets live in the vault. */
export interface Sender {
  id: string;
  email: string;
  name: string;
  /** Where the Sent copy goes (BCC) or whose Sent folder gets it (IMAP). */
  gmailAddress: string;
  transport: TransportConfig;
  copy: CopyMode;
  dkimSelector?: string;
  /** Epoch ms of the last successful connection test. */
  verifiedAt?: number;
}

export interface Settings {
  version: 1;
  senders: Sender[];
  /** Start new messages with the address used last. */
  rememberLast: boolean;
  lastSenderId: string | null;
}

export const DEFAULT_SETTINGS: Settings = { version: 1, senders: [], rememberLast: true, lastSenderId: null };

/** What the Gmail adapter reads from a compose window. */
export interface Draft {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  html: string;
  text: string;
  inReplyTo?: string;
  references?: string[];
  /** Files added with the extension's own "Attach files" button (Gmail's paperclip files can't be read). */
  attachments?: Attachment[];
}

export interface Attachment {
  filename: string;
  contentType: string;
  /** Standard base64. */
  contentBase64: string;
}

/** Combined size limit for attachments (before base64 overhead). */
export const MAX_ATTACHMENT_BYTES = 14 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;

export type CheckStatus = "pass" | "warn" | "fail";
export interface DnsCheck {
  status: CheckStatus;
  title: string;
  detail: string;
}
export interface DnsReport {
  domain: string;
  spf: DnsCheck;
  dkim: DnsCheck;
  dmarc: DnsCheck;
  checkedAt: string;
}

// ---- messages between content script / options / background ----

export type SendOutcome =
  | { ok: true; messageId: string; copy: "pending" | "filed" | "failed" | "none"; copyError?: string }
  | { ok: false; code: "locked" | "not_found" | "invalid" | "transport"; message: string; retryable: boolean };

export interface PublicSender {
  id: string;
  email: string;
  name: string;
}

export interface StateResponse {
  /** Only addresses whose connection test has passed. */
  senders: PublicSender[];
  locked: boolean;
  rememberLast: boolean;
  lastSenderId: string | null;
}

export type Request =
  | { type: "state" }
  | { type: "send"; senderId: string; attemptId: string; draft: Draft }
  | { type: "remember"; senderId: string | null }
  | { type: "unlock"; passphrase: string }
  | { type: "lock" }
  | { type: "openUnlock" }
  | { type: "signIn" }
  | { type: "pendingSignIn" }
  | { type: "completeSignIn"; passphrase: string }
  | { type: "cancelSignIn" }
  | { type: "signOut" }
  | { type: "sync" }
  | { type: "health"; ok: boolean; missing: string[] }
  | { type: "account"; account: GmailAccount };

export type SignInResult =
  | { ok: true; email: string; needsPassphrase: true }
  | { ok: true; email: string; needsPassphrase?: false; sync: SyncResult }
  | { ok: false; code?: "expired"; message?: string };

/** Who is signed in to Gmail, read from the page. Not a secret; stored locally to prefill the add form. */
export interface GmailAccount {
  email: string;
  name: string;
}

/** Result of reading the Send As account (popup and background). */
export type SyncResult =
  | {
      ok: true;
      email: string;
      addresses: { email: string; ready: boolean }[];
      plan: { status: string; quantity: number };
    }
  | { ok: false; code: "signedOut" | "locked" | "expired" | "offline"; message?: string };

export interface HealthRecord {
  ok: boolean;
  missing: string[];
  at: number;
}

export function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}
