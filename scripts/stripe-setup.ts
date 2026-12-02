#!/usr/bin/env bun
/**
 * Creates the Stripe product, price, adjustable-quantity Payment Link and the two Customer
 * Portal configurations (licence keys; the Send As relay) for "$10 per send-as address per month". BILLING IS NOT LIVE: run it in
 * test mode first.
 *
 *   bun scripts/stripe-setup.ts            dry run: prints what it would send, touches nothing
 *   STRIPE_SECRET_KEY=sk_test_… bun scripts/stripe-setup.ts --apply
 *
 * Idempotent: the price is found by lookup_key, so re-running reuses the product
 * and price (a new Payment Link and portal configurations are created each time).
 * If the existing price has a different amount (a price change), a new price is
 * created on the same product and the lookup key moves to it; then update
 * STRIPE_PRICE_ID in apps/hosted/wrangler.jsonc and archive the old price.
 * Afterwards paste the printed URLs into apps/extension/src/core/licence.ts
 * (PAYMENT_LINK_URL, PORTAL_URL). Test keys only unless you pass --live.
 */
import { checkKey, fill, LOOKUP_KEY, planStripeSetup, UNIT_AMOUNT_CENTS } from "./lib/stripe-plan";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const plan = planStripeSetup();

if (!apply) {
  console.log("DRY RUN (nothing is sent). Add --apply with STRIPE_SECRET_KEY=sk_test_… to create these:\n");
  for (const request of plan) {
    console.log(`${request.method} https://api.stripe.com${request.path}  (${request.step})`);
    for (const [key, value] of Object.entries(request.body)) console.log(`    ${key} = ${value}`);
    console.log();
  }
  process.exit(0);
}

const key = checkKey(process.env.STRIPE_SECRET_KEY, args.has("--live"));
const mode = key.includes("_live_") ? "LIVE" : "test";
console.log(`Using a ${mode} key.\n`);

async function stripe<T>(method: string, path: string, body?: Record<string, string>): Promise<T> {
  const response = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: body ? new URLSearchParams(body) : undefined,
  });
  const json = (await response.json()) as T & { error?: { message: string } };
  if (!response.ok) throw new Error(`${method} ${path}: ${json.error?.message ?? response.status}`);
  return json;
}

const ids: { product?: string; price?: string } = {};

const existing = await stripe<{ data: { id: string; product: string; unit_amount: number | null }[] }>(
  "GET",
  `/v1/prices?lookup_keys[]=${LOOKUP_KEY}&active=true`,
);
const current = existing.data[0];
if (current) {
  ids.product = current.product;
  if (current.unit_amount === UNIT_AMOUNT_CENTS) {
    ids.price = current.id;
    console.log(`Reusing price ${ids.price} (product ${ids.product}).`);
  } else {
    console.log(
      `Price ${current.id} is ${current.unit_amount} cents, not ${UNIT_AMOUNT_CENTS}: creating a new price on product ${ids.product}. Archive the old one afterwards.`,
    );
  }
}

let link = "";
let hostedPortal = "";
for (const request of plan) {
  if (request.step === "product" && ids.product) continue;
  if (request.step === "price" && ids.price) continue;
  const result = await stripe<{ id: string; url?: string }>(request.method, request.path, fill(request.body, ids));
  if (request.step === "product") ids.product = result.id;
  if (request.step === "price") ids.price = result.id;
  if (request.step === "payment_link") link = result.url ?? "";
  if (request.step === "portal_hosted") hostedPortal = result.id;
  console.log(`Created ${request.step}: ${result.id}`);
}

console.log(`
Done (${mode} mode). Price: ${ids.price} (set STRIPE_PRICE_ID in apps/hosted/wrangler.jsonc if it changed). Next:
  PAYMENT_LINK_URL = ${link}
  Customer Portal: Stripe Dashboard → Settings → Billing → Customer portal (a configuration was created); create a portal login link
  or enable the portal's no-code link, then set PORTAL_URL.
Paste both into apps/extension/src/core/licence.ts. Billing stays off until BILLING_LIVE is flipped there.
  Send As relay: set STRIPE_PORTAL_CONFIG_ID = ${hostedPortal} in apps/hosted/wrangler.jsonc (no quantity changes in that portal).
`);
