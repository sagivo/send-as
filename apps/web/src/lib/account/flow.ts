import { isSubscribed, type Me } from "./api";

/**
 * The website flow: sign in → how many addresses → set them up → pay → install the extension.
 * Decided from real account state, so a reload (or coming back from Stripe) resumes at the right step.
 */
export type View = "signin" | "count" | "setup" | "pay" | "confirming" | "done";

export const STEPS = ["Sign in", "How many", "Set up", "Pay", "Install"] as const;

export const MAX_TARGET = 50;

export interface FlowState {
  signedIn: boolean;
  me: Me | null;
  /** How many addresses the user said they want (null until chosen). */
  target: number | null;
  /** Just back from Stripe Checkout, waiting for the payment to be confirmed. */
  awaitingPayment: boolean;
}

export function viewFor(s: FlowState): View {
  if (!s.signedIn || !s.me) return "signin";
  if (isSubscribed(s.me)) return "done";
  if (s.awaitingPayment) return "confirming";
  const have = s.me.addresses.length;
  if (s.target === null && have === 0) return "count";
  return have < (s.target ?? have) ? "setup" : "pay";
}

/** 1-based step for the progress bar. */
export function stepOf(view: View): number {
  return { signin: 1, count: 2, setup: 3, pay: 4, confirming: 4, done: 5 }[view];
}

export const clampTarget = (n: number) => Math.min(MAX_TARGET, Math.max(1, Math.round(n) || 1));
