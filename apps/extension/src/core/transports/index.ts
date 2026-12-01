import type { Sender, TransportKind } from "../types";
import { mailgun, postmark, resend, sendgrid } from "./providers";
import { relay } from "./relay";
import type { Transport } from "./types";

export const TRANSPORTS: Record<TransportKind, Transport> = { relay, resend, postmark, sendgrid, mailgun };

export function transportFor(sender: Pick<Sender, "transport">): Transport {
  return TRANSPORTS[sender.transport.kind];
}

/** SPF `include:` a provider's mail servers need in your domain's SPF record (null = depends on your SMTP host). */
export const SPF_INCLUDES: Record<TransportKind, string | null> = {
  relay: null,
  resend: "amazonses.com",
  postmark: "spf.mtasv.net",
  sendgrid: "sendgrid.net",
  mailgun: "mailgun.org",
};

export * from "./types";
export { appendViaRelay } from "./relay";
