import { describe, expect, test } from "bun:test";
import { checkKey, fill, LOOKUP_KEY, planStripeSetup } from "./lib/stripe-plan";

describe("Stripe setup plan: one price, quantity = number of addresses", () => {
  const plan = planStripeSetup();
  const by = (step: string) => plan.find((r) => r.step === step)!;

  test("one product and one recurring per-unit price of $10 / month", () => {
    expect(plan.map((r) => r.step)).toEqual(["product", "price", "payment_link", "portal", "portal_hosted"]);
    expect(by("price").body).toMatchObject({
      currency: "usd",
      unit_amount: "1000",
      transfer_lookup_key: "true",
      billing_scheme: "per_unit",
      "recurring[interval]": "month",
      "recurring[usage_type]": "licensed",
      lookup_key: LOOKUP_KEY,
    });
    expect(Object.keys(by("price").body).some((k) => k.includes("tiers"))).toBe(false);
  });

  test("no free tier or trial, no second plan", () => {
    const text = JSON.stringify(plan);
    expect(text).not.toMatch(/trial|free_trial|team|1500/i);
  });

  test("the Payment Link lets the buyer choose the quantity", () => {
    expect(by("payment_link").body).toMatchObject({
      "line_items[0][adjustable_quantity][enabled]": "true",
      "line_items[0][adjustable_quantity][minimum]": "1",
    });
  });

  test("the licence portal lets customers change the quantity and cancel at period end", () => {
    expect(by("portal").body).toMatchObject({
      "features[subscription_update][enabled]": "true",
      "features[subscription_update][default_allowed_updates][0]": "quantity",
      "features[subscription_cancel][mode]": "at_period_end",
    });
  });

  test("the Send As relay's portal handles invoices, the card and cancelling, never the quantity", () => {
    expect(by("portal_hosted").body).toMatchObject({
      "features[invoice_history][enabled]": "true",
      "features[payment_method_update][enabled]": "true",
      "features[subscription_update][enabled]": "false",
      "features[subscription_cancel][mode]": "at_period_end",
    });
    expect(Object.keys(by("portal_hosted").body).filter((k) => k.startsWith("features[subscription_update]"))).toEqual([
      "features[subscription_update][enabled]",
    ]);
  });

  test("placeholders are filled with created ids", () => {
    const body = fill(by("payment_link").body, { price: "price_1" });
    expect(body["line_items[0][price]"]).toBe("price_1");
    expect(
      fill(by("portal").body, { product: "prod_1", price: "price_1" })[
        "features[subscription_update][products][0][prices][0]"
      ],
    ).toBe("price_1");
  });
});

describe("key safety", () => {
  test("test keys pass, live keys are refused without --live, junk is refused", () => {
    expect(checkKey("sk_test_abc", false)).toBe("sk_test_abc");
    expect(checkKey("rk_test_abc", false)).toBe("rk_test_abc");
    expect(() => checkKey("sk_live_abc", false)).toThrow("LIVE");
    expect(checkKey("sk_live_abc", true)).toBe("sk_live_abc");
    expect(() => checkKey(undefined, false)).toThrow("STRIPE_SECRET_KEY");
    expect(() => checkKey("pk_test_abc", false)).toThrow("doesn't look like");
  });
});
