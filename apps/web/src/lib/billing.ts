import type { Me } from "@fast/shared";
import { track } from "./analytics";
import { authClient, unwrap } from "./auth-client";

/** Redirects to Stripe Checkout for `plan` (or switches an existing subscription). */
export async function startCheckout(plan: string, me: Me) {
  // A past-due subscription needs a new card, not a second subscription
  // (which a fresh checkout would create): send them to the portal.
  if (me.subscription?.status === "past_due") return openBillingPortal();
  void track("checkout_started", { plan });
  await unwrap(
    authClient.subscription.upgrade({
      plan,
      subscriptionId: me.subscription?.id ?? undefined,
      successUrl: "/dashboard/billing?checkout=success",
      cancelUrl: "/dashboard/billing?checkout=canceled",
      returnUrl: "/dashboard/billing",
    }),
  );
}

/** Stripe's hosted portal: invoices, payment methods, plan changes, cancellation. */
export async function openBillingPortal() {
  await unwrap(authClient.subscription.billingPortal({ returnUrl: "/dashboard/billing" }));
}

export async function resumeSubscription(me: Me) {
  await unwrap(authClient.subscription.restore({ subscriptionId: me.subscription?.id ?? undefined }));
}

export function billingErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("isn't configured")) {
    return "Billing isn't configured yet. Add your Stripe keys to the API (see README).";
  }
  return message || "Something went wrong with billing. Please try again.";
}
