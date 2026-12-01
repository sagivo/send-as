import type { Sender } from "../types";

export type FetchFn = typeof fetch;

export interface OutgoingMessage {
  from: { email: string; name: string };
  to: string[];
  cc: string[];
  /** Includes the Gmail copy address in BCC mode. */
  bcc: string[];
  subject: string;
  html: string;
  text: string;
  messageId: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: { filename: string; contentType: string; contentBase64: string }[];
}

export interface SendContext {
  sender: Sender;
  secret: string;
  message: OutgoingMessage;
  /** The complete RFC 5322 message (no Bcc header). */
  raw: string;
  /** Everyone who must receive it (to + cc + bcc). */
  recipients: string[];
  fetch: FetchFn;
}

export class TransportError extends Error {
  constructor(
    message: string,
    public retryable = false,
    public stage?: string,
  ) {
    super(message);
    this.name = "TransportError";
  }
}

export interface Transport {
  label: string;
  /** Host permission patterns the extension must hold to call this transport. */
  origins(sender: Pick<Sender, "transport">): string[];
  send(ctx: SendContext): Promise<void>;
  /** Cheap credential check; resolves with a friendly success message or throws TransportError. */
  verify(sender: Sender, secret: string, fetchFn: FetchFn): Promise<string>;
}

/** fetch with a timeout and friendly network errors. */
export async function request(
  fetchFn: FetchFn,
  service: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  try {
    return await fetchFn(url, {
      ...init,
      signal: AbortSignal.timeout(30_000),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new TransportError(
      timedOut
        ? `${service} took too long to respond.`
        : `Couldn't reach ${service}. Check your connection, and that the extension has permission for it (Settings → Test connection).`,
      true,
      "connect",
    );
  }
}

export async function errorFrom(response: Response, service: string): Promise<TransportError> {
  let detail = "";
  try {
    const body = (await response.clone().json()) as Record<string, unknown>;
    const errors = body.errors as { message?: string }[] | undefined;
    detail = String(body.message ?? body.Message ?? errors?.[0]?.message ?? body.error ?? "").slice(0, 300);
  } catch {
    detail = (await response.text().catch(() => "")).slice(0, 200);
  }
  if (response.status === 401 || response.status === 403) {
    return new TransportError(
      `${service} rejected the API key${detail ? ` (${detail})` : ""}. Check it in Settings.`,
      false,
      "auth",
    );
  }
  if (response.status === 429)
    return new TransportError(`${service} is rate limiting you. Try again in a moment.`, true, "send");
  if (response.status >= 500)
    return new TransportError(`${service} had a problem (${response.status}). Try again.`, true, "send");
  return new TransportError(
    `${service} refused the message${detail ? `: ${detail}` : ` (${response.status})`}.`,
    false,
    "send",
  );
}
