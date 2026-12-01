import { describe, expect, test } from "bun:test";
import { issueSession, readSession, verifyGoogleIdToken } from "./auth";
import { DAILY_SEND_LIMIT, handle, type Deps, type Env } from "./index";
import { MemoryStore } from "./store";

const NOW = 1_800_000_000_000;
const env: Env = {
  DB: undefined as never,
  SESSION_SECRET: "s".repeat(40),
  RESEND_API_KEY: "re_x",
  STRIPE_SECRET_KEY: "sk_x",
  STRIPE_WEBHOOK_SECRET: "whsec_x",
  STRIPE_PRICE_ID: "price_1",
  GOOGLE_CLIENT_ID: "client-1",
  BILLING_ENFORCED: "false",
  SUCCESS_URL: "https://x/ok",
  CANCEL_URL: "https://x/no",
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
  return { calls, store, call, env: e };
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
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
async function withVerifiedDomain(over: Partial<Env> = {}) {
  const s = await signedIn(over);
  await s.call("/v1/domains", post({ domain: "biz.com" }), s.token);
  await s.call("/v1/domains/biz.com", {}, s.token);
  return s;
}

describe("auth", () => {
  test("accepts a valid Google token and issues a session", async () => {
    const s = setup();
    const res = await s.call("/auth/google", post({ idToken: await idToken(), nonce: "n1" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; email: string };
    expect(body.email).toBe("me@biz.com");
    expect((await readSession(env.SESSION_SECRET, body.token, NOW / 1000))?.sub).toBe("g-1");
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
    await failing.call("/v1/domains", post({ domain: "biz.com" }), failing.token);
    await failing.call("/v1/domains/biz.com", {}, failing.token);
    const res = await failing.call("/v1/send", post(message()), failing.token);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret detail");
    expect(s).toBeDefined();
  });
});

describe("billing", () => {
  test("when enforced, sending needs a subscription covering the address count", async () => {
    const s = await withVerifiedDomain({ BILLING_ENFORCED: "true" });
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(402);
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 1, status: "active" });
    expect((await s.call("/v1/send", post(message()), s.token)).status).toBe(200);
    expect((await s.call("/v1/send", post(message("other@biz.com")), s.token)).status).toBe(402);
    await s.store.putSubscription({ userId: "g-1", customer: "c", subscription: "s", quantity: 2, status: "active" });
    expect((await s.call("/v1/send", post(message("other@biz.com")), s.token)).status).toBe(200);
  });
  test("checkout creates a Stripe session carrying the user id", async () => {
    const s = await signedIn();
    const res = await s.call("/v1/billing/checkout", post({ quantity: 3 }), s.token);
    expect(((await res.json()) as { url: string }).url).toBe("https://checkout/x");
    const body = String(s.calls.at(-1)!.init!.body);
    expect(body).toContain("quantity%5D=3");
    expect(body).toContain("client_reference_id=g-1");
    expect((await s.call("/v1/billing/checkout", post({ quantity: 0 }), s.token)).status).toBe(400);
  });
  test("checkout returns to the extension's own redirect URL, and only to that", async () => {
    const s = await signedIn();
    await s.call(
      "/v1/billing/checkout",
      post({ quantity: 1, returnUrl: "https://abcdefghijklmnop.chromiumapp.org/" }),
      s.token,
    );
    const ok = decodeURIComponent(String(s.calls.at(-1)!.init!.body));
    expect(ok).toContain("success_url=https://abcdefghijklmnop.chromiumapp.org/billing/success");
    expect(ok).toContain("cancel_url=https://abcdefghijklmnop.chromiumapp.org/billing/cancel");
    await s.call("/v1/billing/checkout", post({ quantity: 1, returnUrl: "https://evil.example/" }), s.token);
    expect(decodeURIComponent(String(s.calls.at(-1)!.init!.body))).toContain("success_url=https://x/ok");
  });
  test("a second checkout is refused while a subscription is active; the portal handles changes", async () => {
    const s = await signedIn();
    expect((await s.call("/v1/billing/portal", post({}), s.token)).status).toBe(404);
    await s.store.putSubscription({
      userId: "g-1",
      customer: "cus_1",
      subscription: "s",
      quantity: 2,
      status: "active",
    });
    expect((await s.call("/v1/billing/checkout", post({ quantity: 3 }), s.token)).status).toBe(409);
    expect((await s.call("/v1/billing/portal", post({}), s.token)).status).toBe(200);
    expect(String(s.calls.at(-1)!.init!.body)).toContain("customer=cus_1");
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
