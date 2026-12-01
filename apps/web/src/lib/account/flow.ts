import { isPastDue, isSubscribed, type Me } from "./api";

/**
 * The simplified website flow: sign in → add addresses & DNS → activate ($0 today with credit) → install.
 * Decided from real account state, so a reload (or coming back from Stripe) resumes at the right step.
 */
export type View = "signin" | "setup" | "pay" | "confirming" | "done";

export const STEPS = ["Sign in", "Addresses", "Activate", "Install"] as const;

export const MAX_ADDRESSES = 50;

export interface FlowState {
  signedIn: boolean;
  me: Me | null;
  /** True when the user has added addresses and moved to the Activate / review step. */
  readyToActivate: boolean;
  /** Just back from Stripe Checkout, confirming the subscription. */
  awaitingPayment: boolean;
}

export function viewFor(s: FlowState): View {
  if (!s.signedIn || !s.me) return "signin";
  if (isSubscribed(s.me)) return "done";
  if (s.awaitingPayment) return "confirming";
  if (isPastDue(s.me)) return "pay";
  if (s.me.addresses.length === 0) return "setup";
  return s.readyToActivate ? "pay" : "setup";
}

/** 1-based step for the progress bar. */
export function stepOf(view: View): number {
  return { signin: 1, setup: 2, pay: 3, confirming: 3, done: 4 }[view];
}
