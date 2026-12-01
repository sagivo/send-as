import type { Sender } from "./types";

/**
 * Picks the address a reply should come from: the configured address that took
 * part in the thread (e.g. the one the original message was sent to).
 * `participants` are the email addresses found in the visible thread.
 */
export function senderForThread(participants: string[], senders: Pick<Sender, "id" | "email">[]): string | null {
  const seen = new Set(participants.map((p) => p.trim().toLowerCase()));
  return senders.find((sender) => seen.has(sender.email.toLowerCase()))?.id ?? null;
}
