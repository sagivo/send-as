import { describe, expect, test } from "bun:test";
import { issueSession, readSession, verifyGoogleIdToken } from "./auth";
import {
  allowedOrigin,
  DAILY_SEND_LIMIT,
  handle,
  MAX_UNPAID_ADDRESSES,
  productionDeps,
  type Deps,
  type Env,
} from "./core";
import { privatePem, verifies } from "../test/dc-keys";
import { MemoryStore } from "./store";

const NOW = 1_800_000_000_000;
/** End of the current Stripe billing period in the billing tests (ms). */
const PERIOD_END = NOW + 10 * 24 * 3600 * 1000;
const env: Env = {
  DB: undefined as never,
  SESSION_SECRET: "s".repeat(40),
  RESEND_API_KEY: "re_x",
  STRIPE_SECRET_KEY: "sk_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
  STRIPE_PRICE_ID: "price_1",
  GOOGLE_CLIENT_ID: "client-1",
  BILLING_ENFORCED: "false",
  APP_URL: "https://site.test/app",
  WEB_ORIGINS: "https://site.test, http://localhost:4321",
};

const b64u = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const text = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)));

const pair = (await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const jwks = { keys: [{ ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" }] };

async function idToken(over: Record<string, unknown> = {}) {
  const head = text({ alg: "RS256", kid: "k1" });
  const body = text({
    iss: "https://accounts.google.com",
    aud: "client-1",
    exp: NOW / 1000 + 600,
    sub: "g-1",
    email: "Me@Biz.com",
    email_verified: true,
    nonce: "n1",
    ...over,
  });
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${b64u(sig)}`;
}

interface Call {
  url: string;
  init?: RequestInit;
}
function setup(over: Partial<Env> = {}, handler?: (c: Call) => Response) {
  const calls: Call[] = [];
  const store = new MemoryStore();
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (handler) return handler({ url, init });
    if (url.endsWith("/domains")) return Response.json({ id: "d1", status: "not_started", records: [{ type: "TXT" }] });
    if (url.includes("/verify")) return Response.json({ id: "d1" });
    if (url.includes("/domains/")) return Response.json({ id: "d1", status: "verified", records: [] });
    if (url.endsWith("/coupons")) return Response.json({ id: "cpn_welcome_1" });
    if (url.includes("/checkout/sessions/cs_"))
      return Response.json({
        status: "complete",
        client_reference_id: "g-1",
        customer: "cus_confirm_1",
        subscription: {
          id: "sub_confirm_1",
          status: "active",
          customer: "cus_confirm_1",
          items: { data: [{ quantity: 3 }] },
        },
      });
    if (url.includes("checkout") || url.includes("billing_portal")) return Response.json({ url: "https://checkout/x" });
    return Response.json({ id: "em1" });
  }) as unknown as typeof fetch;
  const e = { ...env, ...over };
  const deps: Deps = { store, fetch: fetchFn, now: NOW, jwks };
  const call = (path: string, init: RequestInit = {}, token?: string) =>
    handle(
      new Request(`https://h.test${path}`, {
        ...init,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
      }),
      e,
      deps,
    );
  return { calls, store, call, env: e, deps };
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
/** The same account and fakes, called at a later time. */
const laterCall =
  (s: { env: Env; store: MemoryStore; deps: Deps }, now: number) =>
  (path: string, init: RequestInit = {}, token?: string) =>
    handle(
      new Request(`https://h.test${path}`, {
        ...init,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
      }),
      s.env,
      { ...s.deps, now },
    );
const message = (email = "me@biz.com") => ({
  message: {
    from: { email, name: "Me" },
    to: ["a@x.com"],
    cc: [],
    bcc: [],
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
  },
});

async function signedIn(over: Partial<Env> = {}, handler?: (c: Call) => Response) {
  const s = setup(over, handler);
  const res = await s.call("/auth/google", post({ idToken: await idToken(), nonce: "n1" }));
  const { token } = (await res.json()) as { token: string };
  return { ...s, token };
}
/** Signed in, me@biz.com set up on the account and biz.com verified. */
async function withVerifiedDomain(over: Partial<Env> = {}) {
  const s = await signedIn(over);
  await s.call("/v1/addresses", post({ email: "me@biz.com", name: "Me" }), s.token);
  await s.call("/v1/domains/biz.com", {}, s.token);
  return s;
}
const me = async (s: { call: ReturnType<typeof setup>["call"]; token: string }) =>
  (await (await s.call("/v1/me", {}, s.token)).json()) as {
    addresses: { email: string; name: string; status: string; removeAt: number | null }[];
    archived: { email: string; name: string; archivedAt: number }[];
    billing: { quantity: number; addresses: number };
  };

describe("auth", () => {
  test("accepts a valid Google token and issues a session", async () => {
    const s = setup();
    const res = await s.call("/auth/google", post({ idToken: await idToken(), nonce: "n1" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; email: string };
    expect(body.email).toBe("me@biz.com");
    expect((await readSession(env.SESSION_SECRET, body.token, NOW / 1000))?.sub).toBe("g-1");
  });
  describe("new-user notification", () => {
    const signIn = async (s: ReturnType<typeof setup>) =>
      s.call("/auth/google", post({ idToken: await idToken(), nonce: "n1" }));
    const notices = (s: ReturnType<typeof setup>) => s.calls.filter((c) => c.url === "https://api.resend.com/emails");

    test("emails the operator once, when an account is created", async () => {
      const s = setup({ NEW_USER_NOTIFY_TO: "admin@x.com" });
      expect((await signIn(s)).status).toBe(200);
      const sent = notices(s);
      expect(sent).toHaveLength(1);
      const body = JSON.parse(String(sent[0]!.init!.body));
      expect(body.to).toEqual(["admin@x.com"]);
      expect(body.from).toBe("Send As <noreply@getsendas.com>");
      expect(body.text).toContain("me@biz.com");
      await signIn(s);
      expect(notices(s)).toHaveLength(1);
    });
    test("sends nothing when no address is configured", async () => {
      const s = setup();
      await signIn(s);
      expect(notices(s)).toHaveLength(0);
    });
    test("a failing notification never blocks sign-in", async () => {
      const s = setup({ NEW_USER_NOTIFY_TO: "admin@x.com" }, () => {
        throw new Error("down");
      });
      const res = await signIn(s);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    });
  });
  for (const [name, over] of [
    ["wrong audience", { aud: "other" }],
    ["expired", { exp: NOW / 1000 - 1 }],
    ["unverified email", { email_verified: false }],
    ["wrong nonce", { nonce: "zzz" }],
    ["wrong issuer", { iss: "https://evil.example" }],
  ] as const) {
    test(`rejects ${name}`, async () => {
      expect(
        await verifyGoogleIdToken(await idToken(over), {
          clientId: "client-1",
          nonce: "n1",
          jwks,
          nowSeconds: NOW / 1000,
        }),
      ).toBeNull();
    });
  }
  test("rejects a tampered signature and a forged session", async () => {
    const t = await idToken();
    expect(
      await verifyGoogleIdToken(t.slice(0, -4) + "AAAA", {
        clientId: "client-1",
        nonce: "n1",
        jwks,
        nowSeconds: NOW / 1000,
      }),
    ).toBeNull();
    const session = await issueSession(env.SESSION_SECRET, "u", "u@x.com", NOW / 1000);
    expect(await readSession("other-secret-other-secret-other", session, NOW / 1000)).toBeNull();
    expect(await readSession(env.SESSION_SECRET, session, NOW / 1000 + 31 * 86400)).toBeNull();
  });
  test("v1 needs a session", async () => {
    expect((await setup().call("/v1/me")).status).toBe(401);
  });
});

describe("domains and sending", () => {
  test("registers a domain, returns DNS records, then verifies", async () => {
    const s = await signedIn();
    const added = (await (await s.call("/v1/domains", post({ domain: "Biz.com" }), s.token)).json()) as {
      status: string;
      records: unknown[];
    };
    expect(added.status).toBe("pending");
    expect(added.records).toHaveLength(1);
    const checked = (await (await s.call("/v1/domains/biz.com", {}, s.token)).json()) as { status: string };
    expect(checked.status).toBe("verified");
    expect((await s.store.getDomain("biz.com"))?.status).toBe("verified");
  });
  test("refuses a domain registered to another account and bad names", async () => {
    const s = await signedIn();
    await s.store.putDomain({ domain: "taken.com", userId: "someone-else", resendId: "x", status: "verified" });
    expect((await s.call("/v1/domains", post({ domain: "taken.com" }), s.token)).status).toBe(409);
    expect((await s.call("/v1/domains", post({ domain: "not a domain" }), s.token)).status).toBe(400);
  });
  test("sends through the provider only from a verified own domain", async () => {
    const s = await withVerifiedDomain();
    const res = await s.call("/v1/send", post(message()), s.token);
    expect(res.status).toBe(200);
    const sent = s.calls.at(-1)!;
    expect(sent.url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(sent.init!.body)).from).toBe("Me <me@biz.com>");
    expect((await s.call("/v1/send", post(message("me@other.com")), s.token)).status).toBe(403);
  });
  test("refuses an unverified domain and bad recipients", async () => {
    const s = await signedIn();
    await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(403);
    const v = await withVerifiedDomain();
    const bad = message();
    bad.message.to = ["nope"];
    expect((await v.call("/v1/send", post(bad), v.token)).status).toBe(400);
  });
  test("enforces the daily limit", async () => {
    const s = await withVerifiedDomain();
    s.store.usage.set(`g-1|${new Date(NOW).toISOString().slice(0, 10)}`, DAILY_SEND_LIMIT);
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(429);
  });
  test("provider failure is reported without message data", async () => {
    const s = await withVerifiedDomain();
    const failing = await signedIn({}, ({ url }) =>
      url.includes("/emails")
        ? new Response("secret detail", { status: 500 })
        : Response.json({ id: "d", status: "verified", records: [] }),
    );
    await failing.call("/v1/addresses", post({ email: "me@biz.com" }), failing.token);
    await failing.call("/v1/domains/biz.com", {}, failing.token);
    const res = await failing.call("/v1/send", post(message()), failing.token);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret detail");
    expect(s).toBeDefined();
  });
});

describe("addresses (set up on the website, read by the extension)", () => {
  test("adding an address registers its domain and returns the DNS records", async () => {
    const s = await signedIn();
    const res = await s.call("/v1/addresses", post({ email: " Me@Biz.com ", name: 'Me "Boss"\n' }), s.token);
    const body = (await res.json()) as {
      address: { email: string; name: string };
      domain: { status: string; records: unknown[] };
    };
    expect(body.address).toMatchObject({ email: "me@biz.com", name: "Me  Boss" });
    expect(body.domain.status).toBe("pending");
    expect(body.domain.records).toHaveLength(1);
    expect((await me(s)).addresses).toEqual([
      { email: "me@biz.com", name: "Me  Boss", status: "pending", removeAt: null },
    ]);
    await s.call("/v1/domains/biz.com", {}, s.token);
    expect((await me(s)).addresses[0]!.status).toBe("verified");
    // A second address on the same domain needs no new DNS.
    await s.call("/v1/addresses", post({ email: "sales@biz.com", name: "" }), s.token);
    expect((await me(s)).addresses.map((a) => a.status)).toEqual(["verified", "verified"]);
  });
  test("removing an address frees it; bad input, free webmail, and foreign domains are refused", async () => {
    const s = await withVerifiedDomain();
    expect((await s.call("/v1/addresses/me%40biz.com", { method: "DELETE" }, s.token)).status).toBe(200);
    expect((await me(s)).addresses).toEqual([]);
    expect((await s.call("/v1/addresses", post({ email: "nope" }), s.token)).status).toBe(400);
    // Free webmail domains can't be verified via DNS and are rejected cleanly.
    const webmail = await s.call("/v1/addresses", post({ email: "me@gmail.com" }), s.token);
    expect(webmail.status).toBe(400);
    expect((await webmail.json()) as { message: string }).toMatchObject({
      message: expect.stringContaining("gmail.com"),
    });
    await s.store.putDomain({ domain: "taken.com", userId: "someone-else", resendId: "x", status: "verified" });
    expect((await s.call("/v1/addresses", post({ email: "a@taken.com" }), s.token)).status).toBe(409);
  });
  test("removing the last address on a pending domain cleans up the orphaned pending domain", async () => {
    const s = await signedIn();
    await s.call("/v1/addresses", post({ email: "typo@newbiz.com" }), s.token);
    expect(await s.store.getDomain("newbiz.com")).not.toBeNull();
    expect((await s.call("/v1/addresses/typo%40newbiz.com", { method: "DELETE" }, s.token)).status).toBe(200);
    expect(await s.store.getDomain("newbiz.com")).toBeNull();
  });
  test("before paying you can set up a capped number; after paying, the plan is the limit", async () => {
    const s = await signedIn();
    for (let i = 0; i < MAX_UNPAID_ADDRESSES; i++)
      await s.store.putAddress({ userId: "g-1", email: `a${i}@biz.com`, name: "", createdAt: i });
    expect((await s.call("/v1/addresses", post({ email: "one-more@biz.com" }), s.token)).status).toBe(402);
    s.store.addresses.clear();
    await s.call("/v1/addresses", post({ email: "me@biz.com" }), s.token);
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 1, status: "active" });
    expect((await s.call("/v1/addresses", post({ email: "two@biz.com" }), s.token)).status).toBe(402);
    // Renaming an existing address is always allowed.
    expect((await s.call("/v1/addresses", post({ email: "me@biz.com", name: "New" }), s.token)).status).toBe(200);
  });
  test("only addresses set up on the account can send", async () => {
    const s = await withVerifiedDomain();
    expect((await s.call("/v1/send", post(message("other@biz.com")), s.token)).status).toBe(403);
  });
});

describe("CORS", () => {
  test("allows the extension and the configured website origins only", async () => {
    expect(allowedOrigin("chrome-extension://abcdef", env)).toBe("chrome-extension://abcdef");
    expect(allowedOrigin("moz-extension://1234-abcd", env)).toBe("moz-extension://1234-abcd");
    expect(allowedOrigin("https://site.test", env)).toBe("https://site.test");
    expect(allowedOrigin("http://localhost:4321", env)).toBe("http://localhost:4321");
    expect(allowedOrigin("https://evil.example", env)).toBeNull();
    const s = setup();
    const pre = await s.call("/v1/me", { method: "OPTIONS", headers: { origin: "https://site.test" } });
    expect(pre.headers.get("access-control-allow-origin")).toBe("https://site.test");
    expect(pre.headers.get("access-control-allow-methods")).toContain("DELETE");
    const evil = await s.call("/", { headers: { origin: "https://evil.example" } });
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
  });

  test("an internal error is a generic 500 that still carries CORS headers", async () => {
    const s = await signedIn();
    s.store.listDomains = async () => {
      throw new Error("secret detail");
    };
    const res = await s.call("/v1/me", { headers: { origin: "https://site.test" } }, s.token);
    expect(res.status).toBe(500);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://site.test");
    expect(await res.text()).not.toContain("secret detail");
  });
});

describe("billing", () => {
  test("when enforced, sending needs an active plan covering the addresses set up", async () => {
    const s = await signedIn({ BILLING_ENFORCED: "true" });
    await s.call("/v1/addresses", post({ email: "me@biz.com", name: "Me" }), s.token);
    // A domain verified earlier (e.g. on a plan that has since been canceled).
    await s.store.putDomain({ domain: "biz.com", userId: "g-1", resendId: "d1", status: "verified" });
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(402);
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 1, status: "active" });
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(200);
    // Plan lowered below the addresses set up (in the billing portal): sending stops until it's fixed.
    await s.store.putAddress({ userId: "g-1", email: "other@biz.com", name: "", createdAt: NOW });
    expect((await s.call("/v1/send", post(message("other@biz.com")), s.token)).status).toBe(402);
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 2, status: "active" });
    expect((await s.call("/v1/send", post(message("other@biz.com")), s.token)).status).toBe(200);
  });
  test("when enforced, domains are registered with the provider only after payment", async () => {
    const s = await signedIn({ BILLING_ENFORCED: "true" });
    const added = await s.call("/v1/addresses", post({ email: "me@biz.com", name: "Me" }), s.token);
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject({ address: { email: "me@biz.com", status: "pending" }, domain: null });
    await s.call("/v1/addresses", post({ email: "sales@other.com" }), s.token);
    expect(s.calls.some((c) => c.url.startsWith("https://api.resend.com"))).toBe(false);
    expect(await s.store.getDomain("biz.com")).toBeNull();
    expect((await me(s)).addresses.map((a) => a.status)).toEqual(["pending", "pending"]);
    // Names are still checked before payment: free webmail and other accounts' domains are refused.
    expect((await s.call("/v1/addresses", post({ email: "me@gmail.com" }), s.token)).status).toBe(400);
    await s.store.putDomain({ domain: "taken.com", userId: "someone-else", resendId: "x", status: "verified" });
    expect((await s.call("/v1/addresses", post({ email: "a@taken.com" }), s.token)).status).toBe(409);
    // DNS setup is refused until the plan is active.
    const early = await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
    expect(early.status).toBe(402);
    expect(await early.json()).toMatchObject({ stage: "billing" });
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 3, status: "past_due" });
    expect((await s.call("/v1/domains", post({ domain: "biz.com" }), s.token)).status).toBe(402);
    expect(s.calls.some((c) => c.url.startsWith("https://api.resend.com"))).toBe(false);
    // Paid: the website sets up each domain, and new addresses register theirs right away.
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 3, status: "active" });
    const setUp = await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
    expect(await setUp.json()).toMatchObject({ ok: true, domain: "biz.com", status: "pending" });
    expect(s.calls.filter((c) => c.url === "https://api.resend.com/domains")).toHaveLength(1);
    // Setting up again is idempotent: it reports the state, it doesn't register twice.
    await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
    expect(s.calls.filter((c) => c.url === "https://api.resend.com/domains")).toHaveLength(1);
    const third = await s.call("/v1/addresses", post({ email: "hi@third.com" }), s.token);
    expect(await third.json()).toMatchObject({ domain: { domain: "third.com", status: "pending" } });
    expect(await s.store.getDomain("third.com")).not.toBeNull();
  });
  test("checkout charges the full price by default (no free plan, no welcome credit) and accepts promotion codes", async () => {
    const s = await signedIn();
    expect((await s.call("/v1/billing/checkout", post({}), s.token)).status).toBe(400);
    for (const email of ["a@biz.com", "b@biz.com", "c@biz.com"])
      await s.call("/v1/addresses", post({ email }), s.token);
    const info = (await (await s.call("/v1/me", {}, s.token)).json()) as {
      billing: { pricePerAddressCents: number; creditCents: number; dueTodayCents: number; creditApplied: boolean };
    };
    expect(info.billing).toMatchObject({
      pricePerAddressCents: 1000,
      creditCents: 0,
      dueTodayCents: 3000,
      creditApplied: false,
    });
    const res = await s.call("/v1/billing/checkout", post({ quantity: 1 }), s.token);
    expect((await res.json()) as { url: string; creditCents: number; dueTodayCents: number }).toMatchObject({
      url: "https://checkout/x",
      creditCents: 0,
      dueTodayCents: 3000,
    });
    expect(s.calls.some((c) => c.url.endsWith("/coupons"))).toBe(false);
    const body = decodeURIComponent(String(s.calls.at(-1)!.init!.body));
    expect(body).toContain("line_items[0][quantity]=3");
    expect(body).toContain("client_reference_id=g-1");
    expect(body).toContain("allow_promotion_codes=true");
    expect(body).not.toContain("discounts[0][coupon]");
    expect(body).toContain("success_url=https://site.test/app?checkout=success&session_id={CHECKOUT_SESSION_ID}");
    expect(body).toContain("cancel_url=https://site.test/app?checkout=cancel");
    // Without a credit, confirming doesn't record one.
    await s.call("/v1/billing/confirm", post({ sessionId: "cs_test_123" }), s.token);
    expect(await s.store.getCredit("g-1")).toBeNull();
    const after = (await (await s.call("/v1/me", {}, s.token)).json()) as { billing: { creditApplied: boolean } };
    expect(after.billing.creditApplied).toBe(false);
  });
  test("an opted-in first-month credit makes the first checkout $0", async () => {
    const s = await signedIn({ WELCOME_CREDIT_CENTS: "first_month" });
    for (const email of ["a@biz.com", "b@biz.com", "c@biz.com"])
      await s.call("/v1/addresses", post({ email }), s.token);
    const res = await s.call("/v1/billing/checkout", post({}), s.token);
    expect(await res.json()).toMatchObject({ ok: true, creditCents: 3000, dueTodayCents: 0 });
    const couponCall = s.calls.find((c) => c.url.endsWith("/coupons"))!;
    expect(decodeURIComponent(String(couponCall.init!.body))).toContain("amount_off=3000");
    expect(decodeURIComponent(String(couponCall.init!.body))).toContain("duration=once");
    const body = decodeURIComponent(String(s.calls.at(-1)!.init!.body));
    expect(body).toContain("payment_method_collection=if_required");
    expect(body).toContain("discounts[0][coupon]=cpn_welcome_1");
    expect(body).not.toContain("allow_promotion_codes");
  });
  test("checkout confirms immediately on return and marks an opted-in credit as used", async () => {
    const s = await signedIn({ WELCOME_CREDIT_CENTS: "first_month" });
    await s.call("/v1/addresses", post({ email: "a@biz.com" }), s.token);
    await s.call("/v1/billing/checkout", post({}), s.token);
    const confirmed = await s.call("/v1/billing/confirm", post({ sessionId: "cs_test_123" }), s.token);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({ ok: true, status: "active", quantity: 3 });
    expect(await s.store.getSubscription("g-1")).toMatchObject({
      customer: "cus_confirm_1",
      subscription: "sub_confirm_1",
      quantity: 3,
      status: "active",
    });
    expect((await s.store.getCredit("g-1"))?.appliedAt).toBe(NOW);
    // Once canceled, a returning user reuses their customer and does not receive a second welcome credit.
    await s.store.putSubscription({
      userId: "g-1",
      customer: "cus_confirm_1",
      subscription: "sub_confirm_1",
      quantity: 3,
      status: "canceled",
    });
    const retry = await s.call("/v1/billing/checkout", post({}), s.token);
    expect(await retry.json()).toMatchObject({ ok: true, creditCents: 0, dueTodayCents: 1000 });
    const retryBody = decodeURIComponent(String(s.calls.at(-1)!.init!.body));
    expect(retryBody).toContain("customer=cus_confirm_1");
    expect(retryBody).not.toContain("customer_email=");
    expect(retryBody).toContain("allow_promotion_codes=true");
  });
  test("checkout supports fixed credit, disabled credit, and preconfigured coupon ID", async () => {
    const fixed = await signedIn({ WELCOME_CREDIT_CENTS: "500" });
    for (const email of ["a@biz.com", "b@biz.com"]) await fixed.call("/v1/addresses", post({ email }), fixed.token);
    const res = await fixed.call("/v1/billing/checkout", post({}), fixed.token);
    expect(await res.json()).toMatchObject({ ok: true, creditCents: 500, dueTodayCents: 1500 });

    const pre = await signedIn({ WELCOME_CREDIT_CENTS: "first_month", STRIPE_CREDIT_COUPON_ID: "cpn_pre" });
    await pre.call("/v1/addresses", post({ email: "a@biz.com" }), pre.token);
    await pre.call("/v1/billing/checkout", post({}), pre.token);
    expect(pre.calls.some((c) => c.url.endsWith("/coupons"))).toBe(false);
    expect(decodeURIComponent(String(pre.calls.at(-1)!.init!.body))).toContain("discounts[0][coupon]=cpn_pre");
    expect((await pre.store.getCredit("g-1"))?.stripeCoupon).toBe("cpn_pre");

    // A coupon ID alone doesn't turn a credit on.
    const couponOnly = await signedIn({ STRIPE_CREDIT_COUPON_ID: "cpn_pre" });
    await couponOnly.call("/v1/addresses", post({ email: "a@biz.com" }), couponOnly.token);
    const resCouponOnly = await couponOnly.call("/v1/billing/checkout", post({}), couponOnly.token);
    expect(await resCouponOnly.json()).toMatchObject({ ok: true, creditCents: 0, dueTodayCents: 1000 });

    const none = await signedIn({ WELCOME_CREDIT_CENTS: "0" });
    await none.call("/v1/addresses", post({ email: "a@biz.com" }), none.token);
    const resNone = await none.call("/v1/billing/checkout", post({}), none.token);
    expect(await resNone.json()).toMatchObject({ ok: true, creditCents: 0, dueTodayCents: 1000 });
  });
  test("a second checkout is refused while active or past_due; the portal handles changes", async () => {
    const s = await withVerifiedDomain();
    expect((await s.call("/v1/billing/portal", post({}), s.token)).status).toBe(404);
    await s.store.putSubscription({
      userId: "g-1",
      customer: "cus_1",
      subscription: "s",
      quantity: 1,
      status: "past_due",
    });
    const pastDue = await s.call("/v1/billing/checkout", post({}), s.token);
    expect(pastDue.status).toBe(409);
    expect(await pastDue.json()).toMatchObject({ stage: "portal" });
    await s.store.putSubscription({
      userId: "g-1",
      customer: "cus_1",
      subscription: "s",
      quantity: 1,
      status: "active",
    });
    expect((await s.call("/v1/billing/checkout", post({}), s.token)).status).toBe(409);
    expect((await s.call("/v1/billing/portal", post({}), s.token)).status).toBe(200);
    const portal = decodeURIComponent(String(s.calls.at(-1)!.init!.body));
    expect(portal).toContain("customer=cus_1");
    expect(portal).toContain("return_url=https://site.test/app");
    expect(portal).not.toContain("configuration=");
    const configured = await withVerifiedDomain({ STRIPE_PORTAL_CONFIG_ID: "bpc_send_as" });
    await configured.store.putSubscription({
      userId: "g-1",
      customer: "cus_1",
      subscription: "s",
      quantity: 1,
      status: "active",
    });
    await configured.call("/v1/billing/portal", post({}), configured.token);
    expect(String(configured.calls.at(-1)!.init!.body)).toContain("configuration=bpc_send_as");
  });
  describe("managing addresses on an active plan", () => {
    const stripeFake = (opts: { chargeFails?: boolean; cancelling?: boolean } = {}) =>
      ((c: Call) => {
        if (c.url.includes("api.resend.com")) {
          if (c.url.endsWith("/domains")) return Response.json({ id: "d1", status: "not_started", records: [] });
          return Response.json({ id: "d1", status: "verified", records: [] });
        }
        if (c.url.includes("/v1/subscriptions/sub_1") && !c.init?.method)
          return Response.json({
            status: "active",
            cancel_at_period_end: !!opts.cancelling,
            items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END / 1000 }] },
            default_payment_method: null,
            customer: c.url.includes("expand")
              ? { invoice_settings: { default_payment_method: { card: { brand: "visa", last4: "4242" } } } }
              : "cus_1",
          });
        if (c.url.endsWith("/v1/subscriptions/sub_1"))
          return opts.chargeFails ? Response.json({}, { status: 402 }) : Response.json({ id: "sub_1" });
        if (c.url.endsWith("/v1/invoices/create_preview"))
          return Response.json({
            lines: {
              data: [
                { amount: -400, proration: true },
                { amount: 700, parent: { subscription_item_details: { proration: true } } },
                { amount: 2000, proration: false },
              ],
            },
          });
        return Response.json({ id: "x" });
      }) as (c: Call) => Response;
    const stripeBodies = (s: { calls: Call[] }) =>
      s.calls
        .filter((c) => c.url.startsWith("https://api.stripe.com") && c.init?.method === "POST")
        .map((c) => decodeURIComponent(String(c.init!.body)));
    const subscribed = async (quantity: number, opts: { chargeFails?: boolean } = {}) => {
      const s = await signedIn({ BILLING_ENFORCED: "true" }, stripeFake(opts));
      await s.store.putSubscription({
        userId: "g-1",
        customer: "cus_1",
        subscription: "sub_1",
        quantity,
        status: "active",
      });
      for (const e of ["a@biz.com", "b@biz.com"].slice(0, quantity))
        await s.store.putAddress({ userId: "g-1", email: e, name: "", createdAt: 1 });
      await s.store.putDomain({ domain: "biz.com", userId: "g-1", resendId: "d1", status: "verified" });
      return s;
    };

    test("removing an address keeps it working until renewal, lowers the next invoice, and refunds nothing", async () => {
      const s = await subscribed(2);
      const res = await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ removeAt: PERIOD_END });
      const [update] = stripeBodies(s);
      expect(update).toContain("items[0][id]=si_1");
      expect(update).toContain("items[0][quantity]=1");
      expect(update).toContain("proration_behavior=none");
      expect(update).not.toContain("payment_behavior");
      const now = await me(s);
      expect(now.billing).toMatchObject({ quantity: 1, addresses: 1 });
      expect(now.addresses.find((a) => a.email === "b@biz.com")?.removeAt).toBe(PERIOD_END);
      // Still on the account (and the extension's list) until renewal, so it can still send.
      expect((await s.call("/v1/send", post(message("b@biz.com")), s.token)).status).toBe(200);
      // Removing again changes nothing; it is no longer counted, so the other address is the last one.
      expect((await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token)).status).toBe(200);
      expect((await s.call("/v1/addresses/a%40biz.com", { method: "DELETE" }, s.token)).status).toBe(409);
      expect(stripeBodies(s)).toHaveLength(1);
    });
    test("after renewal a removed address is gone and can no longer send", async () => {
      const s = await subscribed(2);
      await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token);
      const later = { ...s, call: laterCall(s, PERIOD_END) };
      const after = await me(later);
      expect(after.addresses.map((a) => a.email)).toEqual(["a@biz.com"]);
      // It moves to the archive (dated when it stopped working) instead of vanishing.
      expect(after.archived).toEqual([{ email: "b@biz.com", name: "", archivedAt: PERIOD_END }]);
      expect((await later.call("/v1/send", post(message("b@biz.com")), s.token)).status).toBe(403);
      // The verified domain stays: a@biz.com still uses it.
      expect(await s.store.getDomain("biz.com")).not.toBeNull();
    });
    test("an archived address can be added again, and deleting it again keeps it archived", async () => {
      const s = await subscribed(2);
      await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token);
      const later = { ...s, call: laterCall(s, PERIOD_END) };
      expect((await me(later)).archived.map((a) => a.email)).toEqual(["b@biz.com"]);
      expect((await later.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token)).status).toBe(200);
      expect((await me(later)).archived.map((a) => a.email)).toEqual(["b@biz.com"]);
      expect((await later.call("/v1/billing/address", post({ email: "b@biz.com", name: "B" }), s.token)).status).toBe(
        200,
      );
      const back = await me(later);
      expect(back.archived).toEqual([]);
      expect(back.addresses.map((a) => a.email)).toEqual(["a@biz.com", "b@biz.com"]);
    });
    test("Keep undoes a removal before renewal without charging", async () => {
      const s = await subscribed(2);
      await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token);
      expect((await s.call("/v1/addresses/b%40biz.com/restore", post({}), s.token)).status).toBe(200);
      const restore = stripeBodies(s).at(-1)!;
      expect(restore).toContain("items[0][quantity]=2");
      expect(restore).toContain("proration_behavior=none");
      const now = await me(s);
      expect(now.billing).toMatchObject({ quantity: 2, addresses: 2 });
      expect(now.addresses.every((a) => a.removeAt === null)).toBe(true);
      expect((await s.call("/v1/addresses/c%40biz.com/restore", post({}), s.token)).status).toBe(404);
    });
    test("buying an address that is leaving points to Keep instead", async () => {
      const s = await subscribed(2);
      await s.call("/v1/addresses/b%40biz.com", { method: "DELETE" }, s.token);
      const res = await s.call("/v1/billing/address", post({ email: "b@biz.com" }), s.token);
      expect(res.status).toBe(409);
      expect(((await res.json()) as { message: string }).message).toContain("Keep");
    });
    test("the billing summary reads renewal, cancellation and card live from Stripe", async () => {
      const s = await subscribed(2);
      const res = await s.call("/v1/billing/summary", {}, s.token);
      expect(await res.json()).toEqual({
        ok: true,
        status: "active",
        quantity: 2,
        monthlyCents: 2000,
        renewsAt: PERIOD_END,
        cancelAt: null,
        card: { brand: "visa", last4: "4242" },
      });
      const cancelling = await subscribed(1, { cancelling: true });
      expect(await (await cancelling.call("/v1/billing/summary", {}, cancelling.token)).json()).toMatchObject({
        renewsAt: null,
        cancelAt: PERIOD_END,
      });
      const none = await signedIn({ BILLING_ENFORCED: "true" }, stripeFake());
      expect((await none.call("/v1/billing/summary", {}, none.token)).status).toBe(404);
    });
    test("the last address can't be removed while subscribed (cancel in billing instead)", async () => {
      const s = await subscribed(1);
      const res = await s.call("/v1/addresses/a%40biz.com", { method: "DELETE" }, s.token);
      expect(res.status).toBe(409);
      expect((await me(s)).addresses).toHaveLength(1);
    });
    test("buying an address previews the prorated charge, charges it, then registers the domain", async () => {
      const s = await subscribed(1);
      const preview = await s.call("/v1/billing/address-preview", post({}), s.token);
      expect(await preview.json()).toMatchObject({ quantity: 2, monthlyCents: 2000, dueTodayCents: 300 });
      const res = await s.call("/v1/billing/address", post({ email: "New@biz.com", name: "New" }), s.token);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ address: { email: "new@biz.com", status: "verified" }, quantity: 2 });
      const charge = stripeBodies(s).find((b) => b.includes("items[0][quantity]=2"))!;
      expect(charge).toContain("proration_behavior=always_invoice");
      expect(charge).toContain("payment_behavior=error_if_incomplete");
      expect((await me(s)).billing.quantity).toBe(2);
      expect((await me(s)).addresses.map((a) => a.email)).toEqual(["a@biz.com", "new@biz.com"]);
    });
    test("a declined card adds nothing; bad input, duplicates and foreign domains are refused before charging", async () => {
      const s = await subscribed(1, { chargeFails: true });
      const declined = await s.call("/v1/billing/address", post({ email: "new@biz.com" }), s.token);
      expect(declined.status).toBe(402);
      expect((await me(s)).addresses).toHaveLength(1);
      expect((await me(s)).billing.quantity).toBe(1);
      expect((await s.call("/v1/billing/address", post({ email: "nope" }), s.token)).status).toBe(400);
      expect((await s.call("/v1/billing/address", post({ email: "a@biz.com" }), s.token)).status).toBe(409);
      await s.store.putDomain({ domain: "taken.com", userId: "someone-else", resendId: "x", status: "verified" });
      expect((await s.call("/v1/billing/address", post({ email: "a@taken.com" }), s.token)).status).toBe(409);
      expect(stripeBodies(s).filter((b) => b.includes("proration_behavior=always_invoice"))).toHaveLength(1);
    });
    test("buying needs an active plan, and is only for when the plan is full", async () => {
      const unpaid = await signedIn({ BILLING_ENFORCED: "true" }, stripeFake());
      expect((await unpaid.call("/v1/billing/address", post({ email: "a@biz.com" }), unpaid.token)).status).toBe(402);
      const spare = await subscribed(2);
      await spare.store.deleteAddress("g-1", "b@biz.com");
      expect((await spare.call("/v1/billing/address", post({ email: "c@biz.com" }), spare.token)).status).toBe(409);
    });
  });
  test("webhook verifies the signature and stores the subscription", async () => {
    const s = setup();
    const payload = JSON.stringify({
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_1",
          status: "active",
          customer: "cus_1",
          metadata: { user_id: "g-1" },
          items: { data: [{ quantity: 4 }] },
        },
      },
    });
    const t = NOW / 1000;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
    const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(
      (
        await s.call("/stripe/webhook", {
          method: "POST",
          body: payload,
          headers: { "stripe-signature": `t=${t},v1=${"0".repeat(64)}` },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await s.call("/stripe/webhook", {
          method: "POST",
          body: payload,
          headers: { "stripe-signature": `t=${t},v1=${hex}` },
        })
      ).status,
    ).toBe(200);
    expect((await s.store.getSubscription("g-1"))?.quantity).toBe(4);
  });
});

describe("production wiring", () => {
  test("deps.fetch works when called as a method (Workers throw 'Illegal invocation' on a bare global)", async () => {
    const original = globalThis.fetch;
    // Mimic the Workers runtime: the global only works when `this` is the global object.
    globalThis.fetch = function (this: unknown) {
      if (this !== globalThis && this !== undefined) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response("ok"));
    } as typeof fetch;
    try {
      const deps = productionDeps({ DB: undefined as never } as Env);
      expect(await (await deps.fetch("https://example.test")).text()).toBe("ok");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("one-click DNS (Domain Connect)", () => {
  const records = [
    { type: "MX", name: "send", value: "feedback-smtp.us-east-1.amazonses.com", priority: 10 },
    { type: "TXT", name: "send", value: "v=spf1 include:amazonses.com ~all" },
    { type: "TXT", name: "resend._domainkey", value: "p=MIGfMA0GCSq" },
  ];
  const fakes =
    (status = "pending", rows: unknown[] = records, version: number | string | null = 1) =>
    (c: Call) => {
      if (c.url.includes("cloudflare-dns.com"))
        return Response.json({ Answer: [{ type: 16, data: '"api.cloudflare.com/client/v4/dns/domainconnect"' }] });
      if (c.url.includes("/v2/biz.com/settings"))
        return Response.json({
          providerDisplayName: "Cloudflare",
          urlAPI: "https://api.cloudflare.com/client/v4/dns/domainconnect",
          urlSyncUX: "https://dash.cloudflare.com/domainconnect",
        });
      if (c.url.endsWith("/v2/domainTemplates/providers/getsendas.com/services/email"))
        return version === null ? new Response(null) : Response.json({ version });
      if (c.url.endsWith("/domains")) return Response.json({ id: "d1", status: "not_started", records: rows });
      if (c.url.includes("/verify")) return Response.json({ id: "d1" });
      return Response.json({ id: "d1", status, records: rows });
    };
  const connect = async (over: Partial<Env>, handler = fakes(), zone = "biz.com", supportsManualCname = false) => {
    const s = await signedIn(over, handler);
    await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
    return { s, res: await s.call("/v1/domains/biz.com/connect", post({ zone, supportsManualCname }), s.token) };
  };

  test("returns a signed link to the DNS host's approval page", async () => {
    const { res } = await connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { provider: string; url: string };
    expect(body.provider).toBe("Cloudflare");
    const url = new URL(body.url);
    expect(url.origin + url.pathname).toBe(
      "https://dash.cloudflare.com/domainconnect/v2/domainTemplates/providers/getsendas.com/services/email/apply",
    );
    expect(url.searchParams.get("domain")).toBe("biz.com");
    expect(url.searchParams.get("host")).toBeNull();
    expect(url.searchParams.get("dkim")).toBe("MIGfMA0GCSq");
    expect(url.searchParams.get("region")).toBe("us-east-1");
    expect(url.searchParams.get("groupId")).toBe("sending");
    expect(await verifies(url.search.slice(1))).toBe(true);
  });
  const forge = { type: "CNAME", name: "rsend", value: "send.forge.rmta.net" };
  test("v2: a single approval covers all four records; three-record domains select only sending", async () => {
    for (const withForge of [true, false]) {
      const rows = withForge ? [forge, ...records] : records;
      const { res } = await connect(
        { DOMAIN_CONNECT_PRIVATE_KEY: privatePem },
        fakes("pending", rows, withForge ? 2 : "2"),
        "biz.com",
        true,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { manualCname?: string; url: string };
      expect(body.manualCname).toBeUndefined();
      const url = new URL(body.url);
      expect(url.searchParams.get("groupId")).toBe(withForge ? null : "sending");
      expect(await verifies(url.search.slice(1))).toBe(true);
    }
  });
  test("never promises the Forge record without a confirmed template version", async () => {
    for (const version of [null, "invalid", 3]) {
      const { res } = await connect(
        { DOMAIN_CONNECT_PRIVATE_KEY: privatePem },
        fakes("pending", [forge, ...records], version),
        "biz.com",
        true,
      );
      expect(res.status).toBe(404);
    }
  });
  test("v1: Cloudflare plus Forge requires a separate CNAME step and an exact template match", async () => {
    const setup = (row = forge, enabled = true) =>
      connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem }, fakes("pending", [row, ...records]), "biz.com", enabled);
    const { res } = await setup();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { manualCname: string; url: string };
    expect(body.manualCname).toBe("rsend");
    expect(await verifies(new URL(body.url).search.slice(1))).toBe(true);
    expect((await setup(forge, false)).res.status).toBe(404);
    expect((await setup({ ...forge, name: "links" })).res.status).toBe(404);
    expect((await setup({ ...forge, value: "other.example" })).res.status).toBe(404);
  });
  test("is off without a signing key, for foreign zones, odd record sets and verified domains", async () => {
    expect((await connect({})).res.status).toBe(404);
    expect((await connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem }, fakes(), "other.com")).res.status).toBe(404);
    expect(
      (await connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem }, fakes("pending", records.slice(1)))).res.status,
    ).toBe(404);
    expect((await connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem }, fakes("verified"))).res.status).toBe(404);
  });
  test("needs a sign-in and the caller's own domain", async () => {
    const { s } = await connect({ DOMAIN_CONNECT_PRIVATE_KEY: privatePem });
    expect((await s.call("/v1/domains/biz.com/connect", post({ zone: "biz.com" }))).status).toBe(401);
    await s.store.putDomain({ domain: "taken.com", userId: "someone-else", resendId: "x", status: "pending" });
    expect((await s.call("/v1/domains/taken.com/connect", post({ zone: "taken.com" }), s.token)).status).toBe(404);
  });
});
