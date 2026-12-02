/**
 * The Stripe objects behind "$10 per send-as address per month, any number of
 * addresses": ONE product and ONE recurring per-unit price (quantity = number
 * of addresses), a Payment Link with an adjustable quantity, and two Customer
 * Portal configurations: one for licence keys (change the quantity, card, cancel)
 * and one for the Send As relay (invoices, card, cancel; its addresses are bought
 * and removed only on the website's account page, so no quantity changes).
 *
 * `planStripeSetup` is pure (it only describes the requests), so it is tested
 * without the network. scripts/stripe-setup.ts sends them.
 */
export const LOOKUP_KEY = "send_as_address_monthly";
export const UNIT_AMOUNT_CENTS = 1000;
export const MAX_ADDRESSES_IN_LINK = 100;

export interface StripeRequest {
  /** Stable name so a re-run can reuse what already exists. */
  step: "product" | "price" | "payment_link" | "portal" | "portal_hosted";
  method: "POST";
  path: string;
  /** Form fields (Stripe's nested `a[b][c]` form encoding), with `{product}` / `{price}` placeholders. */
  body: Record<string, string>;
}

export function planStripeSetup(options: { successUrl?: string } = {}): StripeRequest[] {
  const success = options.successUrl ?? "https://getsendas.com/docs/licence";
  return [
    {
      step: "product",
      method: "POST",
      path: "/v1/products",
      body: {
        name: "Send As: send-as address",
        description: "One custom-domain send-as address in the Send As Gmail extension. Billed per address, per month.",
        "metadata[app]": "send-as",
      },
    },
    {
      step: "price",
      method: "POST",
      path: "/v1/prices",
      body: {
        product: "{product}",
        currency: "usd",
        unit_amount: String(UNIT_AMOUNT_CENTS),
        billing_scheme: "per_unit",
        "recurring[interval]": "month",
        "recurring[usage_type]": "licensed",
        lookup_key: LOOKUP_KEY,
        // Prices are immutable: a price change creates a new price and moves the lookup key to it.
        transfer_lookup_key: "true",
        nickname: "Per address, per month",
        tax_behavior: "unspecified",
      },
    },
    {
      step: "payment_link",
      method: "POST",
      path: "/v1/payment_links",
      body: {
        "line_items[0][price]": "{price}",
        "line_items[0][quantity]": "1",
        "line_items[0][adjustable_quantity][enabled]": "true",
        "line_items[0][adjustable_quantity][minimum]": "1",
        "line_items[0][adjustable_quantity][maximum]": String(MAX_ADDRESSES_IN_LINK),
        allow_promotion_codes: "true",
        billing_address_collection: "auto",
        "after_completion[type]": "redirect",
        "after_completion[redirect][url]": success,
        "metadata[app]": "send-as",
        "subscription_data[metadata][app]": "send-as",
      },
    },
    {
      step: "portal",
      method: "POST",
      path: "/v1/billing_portal/configurations",
      body: {
        "business_profile[headline]": "Manage your Send As addresses",
        "features[invoice_history][enabled]": "true",
        "features[payment_method_update][enabled]": "true",
        "features[subscription_cancel][enabled]": "true",
        "features[subscription_cancel][mode]": "at_period_end",
        "features[subscription_update][enabled]": "true",
        "features[subscription_update][default_allowed_updates][0]": "quantity",
        "features[subscription_update][proration_behavior]": "create_prorations",
        "features[subscription_update][products][0][product]": "{product}",
        "features[subscription_update][products][0][prices][0]": "{price}",
        "metadata[app]": "send-as",
      },
    },
    {
      // STRIPE_PORTAL_CONFIG_ID of apps/hosted. Addresses are bought and removed only on getsendas.com/app (which
      // keeps the subscription's quantity equal to the addresses set up), so this portal can't change the quantity.
      step: "portal_hosted",
      method: "POST",
      path: "/v1/billing_portal/configurations",
      body: {
        "business_profile[headline]": "Send As billing: add or remove addresses at getsendas.com/app",
        "features[invoice_history][enabled]": "true",
        "features[payment_method_update][enabled]": "true",
        "features[subscription_cancel][enabled]": "true",
        "features[subscription_cancel][mode]": "at_period_end",
        "features[subscription_update][enabled]": "false",
        "metadata[app]": "send-as-hosted",
      },
    },
  ];
}

/** Fills `{product}` / `{price}` placeholders. */
export function fill(body: Record<string, string>, ids: { product?: string; price?: string }): Record<string, string> {
  return Object.fromEntries(
    Object.entries(body).map(([key, value]) => [
      key,
      value.replace("{product}", ids.product ?? "{product}").replace("{price}", ids.price ?? "{price}"),
    ]),
  );
}

/** Test keys only, unless the caller explicitly passes `allowLive`. */
export function checkKey(key: string | undefined, allowLive: boolean): string {
  if (!key) throw new Error("Set STRIPE_SECRET_KEY (use a test key: sk_test_… or a restricted rk_test_… key).");
  if (/^(sk|rk)_live_/.test(key) && !allowLive) {
    throw new Error(
      "That is a LIVE Stripe key. This script uses test keys only; pass --live to override once you are sure.",
    );
  }
  if (!/^(sk|rk)_(test|live)_/.test(key)) throw new Error("That doesn't look like a Stripe secret key.");
  return key;
}
