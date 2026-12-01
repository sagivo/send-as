import Stripe from "stripe";

/** A Stripe client for Workers (fetch-based), or null when billing isn't configured. */
export function createStripe(env: Pick<CloudflareBindings, "STRIPE_SECRET_KEY">): Stripe | null {
  return env.STRIPE_SECRET_KEY
    ? new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient() })
    : null;
}
