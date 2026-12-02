import { isPastDue, isSubscribed, type Address, type Me } from "./api";

/**
 * The website flow: sign in → choose addresses → pay → set up DNS → install. Domains are registered with the
 * provider only after payment, so DNS comes third. Decided from real account state, so a reload (or coming back
 * from Stripe) resumes at the right step. Once paid, every later visit opens the dashboard.
 */
export type View = "signin" | "setup" | "pay" | "confirming" | "dns" | "done" | "dashboard";

export const STEPS = ["Sign in", "Addresses", "Payment", "DNS", "Install"] as const;

export const MAX_ADDRESSES = 50;

export interface FlowState {
  signedIn: boolean;
  me: Me | null;
  /** True when the user has chosen their addresses and moved on to payment. */
  readyToActivate: boolean;
  /** Just back from Stripe Checkout, confirming the subscription. */
  awaitingPayment: boolean;
  /** Paid, but chose to finish DNS later and go straight to installing. */
  dnsLater?: boolean;
  /** Paid during this visit: walk through DNS and install once, then the dashboard. */
  onboarding?: boolean;
}

/** Addresses whose domain still needs DNS. */
export const needsDns = (addresses: Address[]) => addresses.some((a) => a.status !== "verified");

export function viewFor(s: FlowState): View {
  if (!s.signedIn || !s.me) return "signin";
  if (isSubscribed(s.me)) {
    if (!s.onboarding) return "dashboard";
    return needsDns(s.me.addresses) && !s.dnsLater ? "dns" : "done";
  }
  if (s.awaitingPayment) return "confirming";
  // A paying account with an unpaid invoice: the dashboard says what to fix.
  if (isPastDue(s.me)) return "dashboard";
  if (s.me.addresses.length === 0) return "setup";
  return s.readyToActivate ? "pay" : "setup";
}

/** 1-based step for the progress bar; null for the dashboard, which has none. */
export function stepOf(view: View): number | null {
  return view === "dashboard" ? null : { signin: 1, setup: 2, pay: 3, confirming: 3, dns: 4, done: 5 }[view];
}
