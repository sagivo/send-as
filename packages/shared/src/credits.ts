/**
 * Account credits. Stored as integer minor units (cents) in the `credit` ledger
 * and applied through Stripe's customer balance, so they reduce the next
 * invoice, including the one a checkout creates.
 */
export type CreditKind = "admin" | "referral";

/** Referral rewards in minor units (cents). Set both to 0 to switch referrals off. */
export const REFERRAL_REWARDS = {
  /** For the person whose code was used, once the new user's first payment succeeds. */
  referrer: 1000,
  /** For the new user, as soon as they redeem a code (applied at their checkout). */
  referee: 1000,
} as const;

/** Largest single admin adjustment, in whole currency units. */
export const MAX_CREDIT_ADJUSTMENT = 1000;

export interface CreditEntry {
  id: string;
  /** Minor units; negative for deductions. */
  amount: number;
  kind: CreditKind;
  note: string | null;
  /** Admin email for manual adjustments. */
  createdBy: string | null;
  createdAt: string;
}

export interface CreditSummary {
  /** Spendable credit in minor units. */
  balance: number;
  currency: string;
  entries: CreditEntry[];
}

/** Response of GET /api/credits. */
export interface MyCredits extends CreditSummary {
  referral: {
    code: string;
    /** Path to share, e.g. /signup?ref=ABCD2345. */
    path: string;
    rewards: { referrer: number; referee: number };
    /** People who signed up with this code. */
    referred: number;
    /** Whether this user has already redeemed someone's code. */
    redeemed: boolean;
  };
}

export interface AdminPromoCode {
  id: string;
  code: string;
  active: boolean;
  /** Human readable, e.g. "20% off" or "$5.00 off". */
  discount: string;
  duration: string;
  timesRedeemed: number;
  maxRedemptions: number | null;
  expiresAt: string | null;
  createdAt: string;
}

export function formatMoney(minor: number, currency: string, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 100);
}
