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
  /** Verified email listed in ADMIN_EMAILS: may open /admin. */
  isAdmin: boolean;
}

/** Response of GET /api/admin/stats. */
export interface AdminStats {
  users: { total: number; today: number; last7Days: number; last30Days: number; verified: number; deactivated: number };
  /** New sign-ups per UTC day for the last 30 days, oldest first (zero days included). */
  signupsByDay: { date: string; count: number }[];
  billing: {
    /** Subscribers on a paid plan whose payments are current. */
    activeSubscribers: number;
    trialing: number;
    pastDue: number;
    /** Subscriptions set to end at the period end. */
    canceling: number;
    /** Monthly recurring revenue in the plan currency, from plan prices (not Stripe invoices). */
    mrr: number;
    currency: string;
    byPlan: { plan: string; count: number }[];
    recent: AdminSubscription[];
  };
}

export interface AdminSubscription {
  userId: string;
  email: string | null;
  plan: string;
  status: string;
  /** Start of the current billing period, i.e. the latest payment cycle. */
  periodStart: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  deactivated: boolean;
  deactivatedReason: string | null;
  plan: PlanId;
  subscriptionStatus: string | null;
  /** Listed in ADMIN_EMAILS: cannot be deactivated from the dashboard. */
  isAdmin: boolean;
}

/** Response of GET /api/admin/users. */
export interface AdminUserList {
  users: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiError {
  error: string;
}
