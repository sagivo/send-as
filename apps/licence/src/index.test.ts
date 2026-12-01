import { describe, expect, test } from "bun:test";
import { verifyLicence } from "../../extension/src/core/licence";
import { generateLicenceKeys } from "../../extension/src/core/licence-sign";
import { handle, KEY_PADDING_DAYS, LOOKUP_KEY, type Env } from "./index";

const NOW = 1_800_000_000_000;
const PERIOD_END = Math.floor(NOW / 1000) + 30 * 86_400;
const { publicKey, privateKeyJwk } = await generateLicenceKeys();

const env: Env = {
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  STRIPE_SECRET_KEY: "rk_test_x",
  LICENCE_PRIVATE_KEY: JSON.stringify(privateKeyJwk),
  RESEND_API_KEY: "re_x",
  LICENCE_FROM: "Send As <licence@example.com>",
  EXPECTED_LIVEMODE: "false",
};

async function sign(body: string, secret = env.STRIPE_WEBHOOK_SECRET, t = Math.floor(NOW / 1000)) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`));
  return `t=${t},v1=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const event = (over: Record<string, unknown> = {}, invoice: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: "evt_1",
    type: "invoice.paid",
    livemode: false,
    data: {
      object: {
        id: "in_1",
        status: "paid",
        customer: "cus_1",
        customer_email: "buyer@example.com",
        subscription: "sub_1",
        ...invoice,
      },
    },
    ...over,
  });

function stripeMock(subscription: Record<string, unknown> = {}, customerEmail: string | null = "c@example.com") {
  const calls: { url: string; init?: RequestInit }[] = [];
  const doFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith("https://api.stripe.com/v1/subscriptions/"))
      return Response.json({
        id: "sub_1",
        status: "active",
        customer: "cus_1",
        items: { data: [{ quantity: 3, current_period_end: PERIOD_END, price: { lookup_key: LOOKUP_KEY } }] },
        ...subscription,
      });
    if (url.startsWith("https://api.stripe.com/v1/customers/")) return Response.json({ email: customerEmail });
    if (url === "https://api.resend.com/emails") return Response.json({ id: "m_1" });
    return new Response("?", { status: 500 });
  }) as typeof fetch;
  return { doFetch, calls, mails: () => calls.filter((c) => c.url.includes("resend")) };
}

async function post(body: string, doFetch: typeof fetch, signature?: string | null, e: Env = env) {
  const headers: Record<string, string> = {};
  const sig = signature === undefined ? await sign(body) : signature;
  if (sig) headers["stripe-signature"] = sig;
  return handle(new Request("https://x/stripe/webhook", { method: "POST", body, headers }), e, doFetch, NOW);
}

describe("stripe webhook", () => {
  test("a paid invoice emails a valid key for the subscription's quantity", async () => {
    const m = stripeMock();
    const res = await post(event(), m.doFetch);
    expect(res.status).toBe(200);
    expect((await res.json()) as unknown).toEqual({ received: true, result: "issued" });
    const [mail] = m.mails();
    const sent = JSON.parse(String(mail!.init!.body));
    expect(sent.to).toEqual(["buyer@example.com"]);
    expect((mail!.init!.headers as Record<string, string>)["idempotency-key"]).toBe("licence-evt_1");
    const key = /sab1\.\S+/.exec(sent.text)![0];
    const payload = await verifyLicence(key, publicKey);
    expect(payload).toMatchObject({ id: "sub_1", addresses: 3, exp: PERIOD_END + KEY_PADDING_DAYS * 86_400 });
  });

  test("rejects a missing, forged, stale or wrongly keyed signature", async () => {
    const m = stripeMock();
    const body = event();
    expect((await post(body, m.doFetch, null)).status).toBe(400);
    expect((await post(body, m.doFetch, await sign(body, "whsec_other"))).status).toBe(400);
    expect(
      (await post(body, m.doFetch, await sign(body, env.STRIPE_WEBHOOK_SECRET, Math.floor(NOW / 1000) - 3600))).status,
    ).toBe(400);
    expect((await post(`${body} `, m.doFetch, await sign(body))).status).toBe(400);
    expect(m.calls).toHaveLength(0);
  });

  test("ignores other events, wrong mode, unpaid invoices and other products", async () => {
    for (const [body, mock] of [
      [event({ type: "invoice.payment_failed" }), stripeMock()],
      [event({ livemode: true }), stripeMock()],
      [event({}, { status: "open" }), stripeMock()],
      [event({}, { subscription: null }), stripeMock()],
      [event(), stripeMock({ status: "canceled" })],
      [
        event(),
        stripeMock({
          items: { data: [{ quantity: 2, current_period_end: PERIOD_END, price: { lookup_key: "other" } }] },
        }),
      ],
    ] as const) {
      const res = await post(body, mock.doFetch);
      expect(res.status).toBe(200);
      expect(mock.mails()).toHaveLength(0);
    }
  });

  test("reads the subscription id from newer invoice shapes and the period from the subscription", async () => {
    const m = stripeMock({
      items: { data: [{ quantity: 1, price: { lookup_key: LOOKUP_KEY } }] },
      current_period_end: PERIOD_END,
    });
    const res = await post(
      event({}, { subscription: undefined, parent: { subscription_details: { subscription: "sub_9" } } }),
      m.doFetch,
    );
    expect(res.status).toBe(200);
    expect(m.calls[0]!.url).toContain("/v1/subscriptions/sub_9");
    expect(m.mails()).toHaveLength(1);
  });

  test("falls back to the customer's email", async () => {
    const m = stripeMock({}, "fallback@example.com");
    await post(event({}, { customer_email: null }), m.doFetch);
    expect(JSON.parse(String(m.mails()[0]!.init!.body)).to).toEqual(["fallback@example.com"]);
  });

  test("a failed email returns 500 so Stripe retries", async () => {
    const m = stripeMock();
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("resend") ? new Response("no", { status: 503 }) : m.doFetch(input, init)) as typeof fetch;
    expect((await post(event(), failing)).status).toBe(500);
  });

  test("other paths and methods", async () => {
    const m = stripeMock();
    expect((await handle(new Request("https://x/"), env, m.doFetch, NOW)).status).toBe(200);
    expect((await handle(new Request("https://x/nope"), env, m.doFetch, NOW)).status).toBe(404);
    expect((await handle(new Request("https://x/stripe/webhook"), env, m.doFetch, NOW)).status).toBe(405);
  });
});
