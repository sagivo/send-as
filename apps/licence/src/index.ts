import { signLicence } from "./sign";
import { verifyStripeSignature } from "./stripe";

/** Must match LOOKUP_KEY in scripts/lib/stripe-plan.ts. */
export const LOOKUP_KEY = "send_as_address_monthly";
/** Days a key outlives the paid period. The extension adds its own 3-day grace on top. */
export const KEY_PADDING_DAYS = 2;

export interface Env {
  STRIPE_WEBHOOK_SECRET: string;
  STRIPE_SECRET_KEY: string;
  LICENCE_PRIVATE_KEY: string;
  RESEND_API_KEY: string;
  LICENCE_FROM: string;
  EXPECTED_LIVEMODE: string;
}

type Fetch = typeof fetch;

interface StripeEvent {
  id: string;
  type: string;
  livemode: boolean;
  data: { object: StripeInvoice };
}
interface StripeInvoice {
  id: string;
  status?: string;
  customer?: string | null;
  customer_email?: string | null;
  subscription?: string | null;
  parent?: { subscription_details?: { subscription?: string | null } | null } | null;
}
interface StripeSubscription {
  id: string;
  status: string;
  customer: string;
  current_period_end?: number;
  items: {
    data: { quantity?: number; current_period_end?: number; price?: { lookup_key?: string | null } }[];
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function stripeGet<T>(env: Env, doFetch: Fetch, path: string): Promise<T> {
  const response = await doFetch(`https://api.stripe.com${path}`, {
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  if (!response.ok) throw new Error(`stripe ${response.status}`);
  return (await response.json()) as T;
}

export interface Issued {
  to: string;
  key: string;
  addresses: number;
  expires: Date;
}

export function emailText({ key, addresses, expires }: Omit<Issued, "to">): string {
  return [
    "Thanks for using Send As.",
    "",
    `Your licence key covers ${addresses} send-as address${addresses === 1 ? "" : "es"} until ${expires.toISOString().slice(0, 10)}:`,
    "",
    key,
    "",
    "Paste it in the extension: Settings > Billing and licence.",
    "A fresh key arrives by email after each monthly payment, and after you change the number of addresses.",
    "Manage or cancel your subscription from the same settings page.",
    "",
    "The key contains no email address or mail data, and the extension checks it on your device.",
    "More: https://getsendas.com/docs/licence",
  ].join("\n");
}

async function sendKey(env: Env, doFetch: Fetch, eventId: string, issued: Issued): Promise<void> {
  const response = await doFetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
      // Stripe retries and replays events: the same event id never emails twice.
      "idempotency-key": `licence-${eventId}`,
    },
    body: JSON.stringify({
      from: env.LICENCE_FROM,
      to: [issued.to],
      subject: "Your Send As licence key",
      text: emailText(issued),
    }),
  });
  if (!response.ok) throw new Error(`mail ${response.status}`);
}

/** Handles one verified `invoice.paid`. Returns a reason when it deliberately does nothing. */
async function fulfil(event: StripeEvent, env: Env, doFetch: Fetch, now: number): Promise<string> {
  const invoice = event.data.object;
  if (invoice.status !== "paid") return "invoice not paid";
  const subscriptionId = invoice.parent?.subscription_details?.subscription ?? invoice.subscription;
  if (!subscriptionId) return "not a subscription invoice";

  // Read the authoritative state instead of trusting the event's line items,
  // whose shape differs between API versions: quantity and period come from the subscription.
  const subscription = await stripeGet<StripeSubscription>(env, doFetch, `/v1/subscriptions/${subscriptionId}`);
  if (subscription.status !== "active" && subscription.status !== "trialing")
    return `subscription ${subscription.status}`;
  const items = subscription.items.data.filter((item) => item.price?.lookup_key === LOOKUP_KEY);
  if (items.length === 0) return "not a Send As subscription";
  const addresses = items.reduce((sum, item) => sum + (item.quantity ?? 0), 0);
  if (!Number.isInteger(addresses) || addresses < 1) return "no quantity";
  const periodEnd = Math.max(...items.map((item) => item.current_period_end ?? subscription.current_period_end ?? 0));
  if (!periodEnd) throw new Error("no period end");

  let to = invoice.customer_email;
  if (!to) {
    const customer = await stripeGet<{ email?: string | null }>(
      env,
      doFetch,
      `/v1/customers/${invoice.customer ?? subscription.customer}`,
    );
    to = customer.email;
  }
  if (!to) throw new Error("no customer email");

  const iat = Math.floor(now / 1000);
  const exp = periodEnd + KEY_PADDING_DAYS * 86_400;
  const key = await signLicence(JSON.parse(env.LICENCE_PRIVATE_KEY) as JsonWebKey, {
    v: 1,
    id: subscription.id,
    addresses,
    iat,
    exp,
  });
  await sendKey(env, doFetch, event.id, { to, key, addresses, expires: new Date(exp * 1000) });
  return "issued";
}

export async function handle(
  request: Request,
  env: Env,
  doFetch: Fetch = fetch,
  now: number = Date.now(),
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/" && request.method === "GET") return json(200, { ok: true, service: "send-as-licence" });
  if (url.pathname !== "/stripe/webhook") return json(404, { error: "not found" });
  if (request.method !== "POST") return json(405, { error: "method not allowed" });

  const raw = await request.text();
  const valid = await verifyStripeSignature(
    raw,
    request.headers.get("stripe-signature"),
    env.STRIPE_WEBHOOK_SECRET,
    Math.floor(now / 1000),
  );
  if (!valid) return json(400, { error: "bad signature" });

  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return json(400, { error: "bad payload" });
  }
  // Test payments must never mint live keys (and vice versa).
  if (event.livemode !== (env.EXPECTED_LIVEMODE === "true"))
    return json(200, { received: true, ignored: "wrong mode" });
  if (event.type !== "invoice.paid") return json(200, { received: true, ignored: event.type });

  try {
    return json(200, { received: true, result: await fulfil(event, env, doFetch, now) });
  } catch {
    // A transient failure: a non-2xx makes Stripe retry for up to three days.
    return json(500, { error: "try again" });
  }
}

export default { fetch: (request: Request, env: Env) => handle(request, env) } satisfies ExportedHandler<Env>;
