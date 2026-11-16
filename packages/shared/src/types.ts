import type { PlanId } from "./plans";

/** Response of GET /api/me — everything the dashboard needs in one call. */
export interface Me {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    image: string | null;
    createdAt: string;
  };
  subscription: {
    /** Stripe subscription ID — pass to upgrade/restore calls. */
    id: string | null;
    plan: PlanId;
    status: string;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  /** Effective plan: the subscribed plan when active, otherwise "free". */
  plan: PlanId;
  /** Has a Stripe customer, including after a subscription ends (for invoices). */
  hasBillingAccount: boolean;
  /** Linked sign-in methods, e.g. ["credential", "google"]. */
  providers: string[];
}

export interface ApiError {
  error: string;
}
