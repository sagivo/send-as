/**
 * Pricing plans. `id` is the key Better Auth's Stripe plugin uses to map a
 * plan to its Stripe price (see apps/api/src/auth.ts). Display data lives
 * here so the pricing page and the API never drift apart.
 */
export type PlanId = "free" | "pro";

export interface Plan {
  id: PlanId;
  name: string;
  description: string;
  /** Monthly price in whole currency units. */
  price: number;
  currency: string;
  features: string[];
  /** Arbitrary usage limits, enforced by your own code (see requirePlan). */
  limits: Record<string, number>;
  cta: string;
  highlighted?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    description: "Everything you need to try it out.",
    price: 0,
    currency: "USD",
    features: ["Up to 3 projects", "Core features", "Community support"],
    limits: { projects: 3 },
    cta: "Get started free",
  },
  {
    id: "pro",
    name: "Pro",
    description: "For people who are serious about results.",
    price: 19,
    currency: "USD",
    features: ["Unlimited projects", "All core features", "Advanced analytics", "Priority email support"],
    limits: { projects: 1000 },
    cta: "Upgrade to Pro",
    highlighted: true,
  },
];

export const PAID_PLANS = PLANS.filter((plan) => plan.price > 0);

export function getPlan(id: string | null | undefined): Plan {
  return PLANS.find((plan) => plan.id === id) ?? PLANS[0]!;
}

/** Subscriptions Stripe considers live (paid up or in trial). */
export const ACTIVE_SUBSCRIPTION_STATUSES = ["active", "trialing"] as const;

/**
 * Statuses that grant access to a paid plan. `past_due` is a grace period:
 * Stripe keeps retrying the card, and the user keeps access while they update
 * it in the billing portal. When Stripe gives up, the subscription becomes
 * `canceled` or `unpaid` and access ends.
 */
export const ENTITLED_SUBSCRIPTION_STATUSES = [...ACTIVE_SUBSCRIPTION_STATUSES, "past_due"] as const;

export function formatPrice(plan: Plan, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: plan.currency,
    maximumFractionDigits: plan.price % 1 === 0 ? 0 : 2,
  }).format(plan.price);
}
